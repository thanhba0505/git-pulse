import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AutoStandupConfig, AutoStandupRun, Prisma } from '@prisma/client';
import { parseStandupBullets } from '../ai/ai-provider.helpers';
import { AiService } from '../ai/ai.service';
import { VALID_AI_ENGINES, ValidAiEngine } from '../ai/dto/ai-connection.dto';
import { redactTokens } from '../common/token-redactor.util';
import { GitHubService, PrActivity } from '../github/github.service';
import { parseParabolMeetingId } from '../parabol/parabol.helpers';
import { ParabolStandupMeeting } from '../parabol/parabol.client';
import { ParabolService } from '../parabol/parabol.service';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { S2SService } from '../s2s/s2s.service';
import { SettingsService } from '../settings/settings.service';
import { DEFAULT_PUSH_PREFERENCES } from '../settings/settings.types';
import {
  AutoStandupStageError,
  buildExactCronSchedule,
  buildStandupCronJobKey,
  classifyStandupError,
  getLocalTimeParts,
  isScheduleDue,
  isValidIanaTimezone,
} from './auto-standup.schedule.util';
import { UpsertAutoStandupJobDto } from './dto/auto-standup.dto';

const LEGACY_SHARED_CRON_JOB_KEY = 'daily-standup-tick';
const STALE_RUNNING_LOCK_MS = 3 * 60 * 1000;
const PARABOL_MEETING_MISSING_MSG =
  'Meeting Parabol đã chọn không còn tồn tại hoặc đã kết thúc. Vui lòng chọn meeting khác trong Cài đặt.';

export type AutoStandupRunStatus = 'RUNNING' | 'SUCCESS' | 'SKIPPED_NO_ACTIVITY' | 'FAILED';

export interface AutoStandupReadiness {
  githubReady: boolean;
  aiReady: boolean;
  parabolReady: boolean;
}

export type ReportPlatformType = 'PARABOL';

export interface AutoStandupAiTarget {
  engine: ValidAiEngine;
  connectionId: string | null;
  model: string;
}

export interface AutoStandupConfigView {
  id: string;
  name: string;
  cronJobId: string | null;
  cronJobKey: string | null;
  enabled: boolean;
  timezone: string;
  runTime: string;
  weekdays: number[];
  reportPlatform: ReportPlatformType;
  parabolConnectionId: string | null;
  parabolMeetingId: string | null;
  parabolMeetingName: string | null;
  parabolPromptId: string | null;
  shareImmediately: boolean;
  includePersonal: boolean;
  includedOrgs: string[];
  aiEngine: ValidAiEngine | null;
  aiConnectionId: string | null;
  aiModel: string | null;
  aiFallbackModels: AutoStandupAiTarget[];
  lastRunAt: Date | null;
  lastStatus: string | null;
}

export interface CronSyncStatus {
  synced: boolean;
  enabled: boolean | null;
  targetUrl?: string;
  error?: string;
}

export interface AutoStandupWorkspaceState {
  jobs: AutoStandupConfigView[];
  readiness: AutoStandupReadiness;
  cronSync?: CronSyncStatus;
}

export interface CronJobExecutionResult {
  configId: string;
  executed: boolean;
  reason?: string;
  status?: string;
  durationMs: number;
}

interface VerifiedParabolTarget {
  connectionId: string | undefined;
  meeting: ParabolStandupMeeting;
  promptId: string;
}

@Injectable()
export class AutoStandupService {
  private readonly logger = new Logger(AutoStandupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly githubService: GitHubService,
    private readonly aiService: AiService,
    private readonly parabolService: ParabolService,
    private readonly settingsService: SettingsService,
    private readonly s2sService: S2SService,
    @Optional() private readonly pushService?: PushService,
  ) {}

  async getWorkspaceState(userId: string): Promise<AutoStandupWorkspaceState> {
    const [rawConfigs, readiness] = await Promise.all([
      this.prisma.autoStandupConfig.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }),
      this.computeReadiness(userId),
    ]);

    return {
      jobs: rawConfigs.map((cfg) => this.toConfigView(cfg)),
      readiness,
    };
  }

  private async validateAndResolveJobInput(userId: string, dto: UpsertAutoStandupJobDto) {
    const timezone = dto.timezone.trim();
    if (!isValidIanaTimezone(timezone)) {
      throw new BadRequestException(`Múi giờ không hợp lệ: ${timezone}`);
    }

    const weekdays = Array.from(new Set(dto.weekdays)).sort((a, b) => a - b);
    const parsedMeetingId = dto.parabolMeetingId
      ? parseParabolMeetingId(dto.parabolMeetingId)
      : null;

    if (dto.parabolMeetingId && !parsedMeetingId) {
      throw new BadRequestException('Parabol meeting ID hoặc URL không hợp lệ.');
    }

    let verifiedMeetingName = dto.parabolMeetingName?.trim() || null;
    let verifiedPromptId = dto.parabolPromptId?.trim() || null;

    if (dto.enabled) {
      if (!parsedMeetingId) {
        throw new BadRequestException(
          'Vui lòng chọn một cuộc họp Standup trên Parabol trước khi bật lịch chạy tự động.',
        );
      }

      const verified = await this.verifyParabolTargetOrThrow(
        userId,
        dto.parabolConnectionId ?? null,
        parsedMeetingId,
        verifiedPromptId,
      );
      verifiedMeetingName = verified.meeting.name;
      verifiedPromptId = verified.promptId;
    }

    const resolvedName = dto.name?.trim() || verifiedMeetingName?.trim() || 'Daily Standup';
    const includedOrgs = Array.from(
      new Set((dto.includedOrgs ?? []).map((o) => o.trim()).filter((o) => o.length > 0)),
    );
    const aiEngine = dto.aiEngine ?? null;
    const aiConnectionId = aiEngine === 'GITHUB_MODELS' ? null : (dto.aiConnectionId ?? null);
    const aiModel = dto.aiModel?.trim() || null;
    const aiFallbackModels = this.normalizeFallbackModels(dto.aiFallbackModels, {
      engine: aiEngine,
      connectionId: aiConnectionId,
      model: aiModel,
    });

    return {
      name: resolvedName.slice(0, 100),
      enabled: dto.enabled,
      timezone,
      runTime: dto.runTime.trim(),
      weekdays,
      reportPlatform: dto.reportPlatform ?? 'PARABOL',
      parabolConnectionId: dto.parabolConnectionId ?? null,
      parabolMeetingId: parsedMeetingId,
      parabolMeetingName: verifiedMeetingName,
      parabolPromptId: verifiedPromptId,
      shareImmediately: dto.shareImmediately ?? false,
      includePersonal: dto.includePersonal ?? true,
      includedOrgs,
      aiEngine,
      aiConnectionId,
      aiModel,
      aiFallbackModels: aiFallbackModels as unknown as Prisma.InputJsonValue,
    };
  }

  async createJob(
    userId: string,
    dto: UpsertAutoStandupJobDto,
  ): Promise<AutoStandupWorkspaceState> {
    const data = await this.validateAndResolveJobInput(userId, dto);

    const created = await this.prisma.autoStandupConfig.create({
      data: {
        userId,
        ...data,
      },
    });

    const cronJobKey = buildStandupCronJobKey(created.id);
    const withKey = await this.prisma.autoStandupConfig.update({
      where: { id: created.id },
      data: { cronJobKey },
    });

    const cronSync = await this.syncSingleCronJobWithGateway(withKey);
    const state = await this.getWorkspaceState(userId);
    return {
      ...state,
      cronSync,
    };
  }

  async updateJob(
    userId: string,
    jobId: string,
    dto: UpsertAutoStandupJobDto,
  ): Promise<AutoStandupWorkspaceState> {
    const existing = await this.prisma.autoStandupConfig.findUnique({ where: { id: jobId } });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundException('Không tìm thấy lịch Standup.');
    }

    const data = await this.validateAndResolveJobInput(userId, dto);
    const cronJobKey = existing.cronJobKey ?? buildStandupCronJobKey(existing.id);

    const updated = await this.prisma.autoStandupConfig.update({
      where: { id: existing.id },
      data: {
        ...data,
        cronJobKey,
      },
    });

    const cronSync = await this.syncSingleCronJobWithGateway(updated);
    const state = await this.getWorkspaceState(userId);
    return {
      ...state,
      cronSync,
    };
  }

  async deleteJob(userId: string, jobId: string): Promise<AutoStandupWorkspaceState> {
    const existing = await this.prisma.autoStandupConfig.findUnique({ where: { id: jobId } });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundException('Không tìm thấy lịch Standup.');
    }

    const jobKey = existing.cronJobKey ?? buildStandupCronJobKey(existing.id);
    await this.deleteGatewayJobAndLegacy(existing.cronJobId, jobKey);

    await this.prisma.autoStandupConfig.delete({ where: { id: existing.id } });
    return this.getWorkspaceState(userId);
  }

  /**
   * Registers or updates a dedicated per-job cron schedule on Central Gateway Cron Broker.
   */
  async syncSingleCronJobWithGateway(config: AutoStandupConfig): Promise<CronSyncStatus> {
    const cronSecret = process.env.CRON_SECRET?.trim();
    const isProduction = process.env.NODE_ENV === 'production';
    const jobKey = config.cronJobKey ?? buildStandupCronJobKey(config.id);

    await this.cleanupLegacySharedCronJob();

    if (!cronSecret) {
      this.logger.warn(
        'CRON_SECRET is not set; registering Central Gateway cron job without X-Cron-Secret header.',
      );
    }

    try {
      const title = `Git Pulse — ${config.name} (${config.runTime} ${config.timezone})`.slice(
        0,
        160,
      );
      const payload: Record<string, unknown> = {
        jobKey,
        title,
        endpointPath: `/internal/cron/daily-standup/${config.id}`,
        httpMethod: 'POST',
        schedule: buildExactCronSchedule(config),
        timeoutSeconds: 30,
        saveResponses: true,
        ...(cronSecret ? { headers: { 'X-Cron-Secret': cronSecret } } : {}),
      };

      if (!config.enabled) {
        payload.enabled = false;
      } else if (isProduction) {
        payload.enabled = true;
      }

      const result = await this.s2sService.call<{
        id?: string;
        enabled?: boolean;
        targetUrl?: string;
      }>('central-gateway', '/cron/jobs', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (result?.id && result.id !== config.cronJobId) {
        await this.prisma.autoStandupConfig.update({
          where: { id: config.id },
          data: {
            cronJobId: result.id,
            cronJobKey: jobKey,
          },
        });
      }

      return {
        synced: true,
        enabled: result?.enabled ?? null,
        targetUrl: result?.targetUrl,
      };
    } catch (error) {
      const safeMsg = redactTokens(error instanceof Error ? error.message : String(error));
      this.logger.warn(
        `Failed to sync standup cron job ${jobKey} with Central Gateway: ${safeMsg}`,
      );
      return {
        synced: false,
        enabled: null,
        error: safeMsg,
      };
    }
  }

  private async deleteGatewayCronJob(cronJobId: string): Promise<void> {
    try {
      await this.s2sService.call('central-gateway', `/cron/jobs/${cronJobId}`, {
        method: 'DELETE',
      });
    } catch (error) {
      const safeMsg = redactTokens(error instanceof Error ? error.message : String(error));
      this.logger.warn(`Failed to delete Gateway cron job ${cronJobId}: ${safeMsg}`);
    }
  }

  async syncUserCronJobsWithGateway(userId: string): Promise<CronSyncStatus> {
    await this.cleanupLegacySharedCronJob();
    const configs = await this.prisma.autoStandupConfig.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });

    if (configs.length === 0) {
      return { synced: true, enabled: null };
    }

    let lastStatus: CronSyncStatus = { synced: true, enabled: null };
    for (const cfg of configs) {
      lastStatus = await this.syncSingleCronJobWithGateway(cfg);
      if (!lastStatus.synced) {
        return lastStatus;
      }
    }
    return lastStatus;
  }

  private async deleteGatewayJobAndLegacy(cronJobId: string | null, jobKey: string): Promise<void> {
    if (cronJobId) {
      await this.deleteGatewayCronJob(cronJobId);
    }

    try {
      const jobs = await this.s2sService.call<Array<{ id: string; jobKey: string }>>(
        'central-gateway',
        '/cron/jobs',
        { method: 'GET' },
      );
      if (!Array.isArray(jobs)) return;

      const targets = jobs.filter(
        (j) => j.jobKey === LEGACY_SHARED_CRON_JOB_KEY || (!cronJobId && j.jobKey === jobKey),
      );
      for (const target of targets) {
        await this.deleteGatewayCronJob(target.id);
      }
    } catch {
      // Best-effort lookup cleanup for legacy or unlinked jobs
    }
  }

  private async cleanupLegacySharedCronJob(): Promise<void> {
    try {
      const jobs = await this.s2sService.call<Array<{ id: string; jobKey: string }>>(
        'central-gateway',
        '/cron/jobs',
        { method: 'GET' },
      );
      if (!Array.isArray(jobs)) return;
      const legacy = jobs.find((j) => j.jobKey === LEGACY_SHARED_CRON_JOB_KEY);
      if (legacy) {
        await this.deleteGatewayCronJob(legacy.id);
      }
    } catch {
      // Best-effort cleanup of deprecated shared job
    }
  }

  /**
   * Manually triggers today's execution for a specific Auto Daily Standup job.
   */
  async runNowForJob(userId: string, jobId: string): Promise<AutoStandupRun> {
    const config = await this.prisma.autoStandupConfig.findUnique({ where: { id: jobId } });
    if (!config || config.userId !== userId) {
      throw new NotFoundException('Không tìm thấy lịch Standup.');
    }

    const parts = getLocalTimeParts(new Date(), config.timezone);
    return this.executeForJob(config, parts.localDate, parts.dayStartUtc, 'MANUAL');
  }

  /**
   * Executes a single Auto Daily Standup job triggered directly by its dedicated Gateway cron job.
   */
  async runJobById(configId: string, now = new Date()): Promise<CronJobExecutionResult> {
    const startedAt = Date.now();
    const config = await this.prisma.autoStandupConfig.findUnique({ where: { id: configId } });

    if (!config) {
      return {
        configId,
        executed: false,
        reason: 'not_found',
        durationMs: Date.now() - startedAt,
      };
    }

    const check = isScheduleDue(config, now);
    if (!check.due) {
      return {
        configId,
        executed: false,
        reason: check.reason,
        durationMs: Date.now() - startedAt,
      };
    }

    const existing = await this.prisma.autoStandupRun.findUnique({
      where: {
        configId_runDate: {
          configId: config.id,
          runDate: check.localDate,
        },
      },
    });

    if (existing) {
      return {
        configId,
        executed: false,
        reason: 'already_processed',
        status: existing.status,
        durationMs: Date.now() - startedAt,
      };
    }

    const run = await this.executeForJob(config, check.localDate, check.dayStartUtc, 'CRON');
    return {
      configId,
      executed: true,
      status: run.status,
      durationMs: Date.now() - startedAt,
    };
  }

  private async executeForJob(
    config: AutoStandupConfig,
    runDate: string,
    dayStartUtc: Date,
    source: 'CRON' | 'MANUAL',
  ): Promise<AutoStandupRun> {
    const startedAt = Date.now();
    const runId = await this.acquireRunLock(config.id, config.userId, runDate, source);

    if (!runId) {
      return this.prisma.autoStandupRun.findUniqueOrThrow({
        where: {
          configId_runDate: {
            configId: config.id,
            runDate,
          },
        },
      });
    }

    try {
      const parabolTarget = await this.verifyParabolTargetOrThrow(
        config.userId,
        config.parabolConnectionId,
        config.parabolMeetingId,
        config.parabolPromptId,
      );

      const activities = await this.githubService.fetchActivity(
        config.userId,
        dayStartUtc.toISOString(),
        undefined,
        {
          includePersonal: config.includePersonal,
          includedOrgs: config.includedOrgs,
        },
      );

      const prsPayload = this.buildSummarizePrItems(activities);
      const commitCount = prsPayload.reduce((acc, item) => acc + item.commits.length, 0);

      if (commitCount === 0) {
        return await this.finalizeRun(runId, config.id, config.userId, source, {
          configName: config.name,
          status: 'SKIPPED_NO_ACTIVITY',
          prCount: 0,
          commitCount: 0,
          parabolMeetingId: parabolTarget.meeting.id,
          parabolMeetingName: parabolTarget.meeting.name,
          errorCode: null,
          errorMessage: null,
          durationMs: Date.now() - startedAt,
        });
      }

      const submission = await this.generateAndSubmitStandup(config, parabolTarget, prsPayload);

      return await this.finalizeRun(runId, config.id, config.userId, source, {
        configName: config.name,
        status: 'SUCCESS',
        prCount: prsPayload.length,
        commitCount,
        summaryPreview: submission.summaryPreview,
        reportHistoryId: submission.reportHistoryId,
        parabolMeetingId: submission.meetingId,
        parabolMeetingName: submission.meetingName,
        parabolMeetingUrl: submission.meetingUrl,
        parabolResponseId: submission.responseId,
        parabolShared: submission.shared,
        errorCode: null,
        errorMessage: null,
        durationMs: Date.now() - startedAt,
      });
    } catch (error) {
      const classified = classifyStandupError(error);
      this.logger.warn(
        `AutoStandup run failed for config=${config.id} user=${config.userId} date=${runDate} [${classified.code}]: ${classified.message}`,
      );

      return await this.finalizeRun(runId, config.id, config.userId, source, {
        configName: config.name,
        status: 'FAILED',
        parabolMeetingId: config.parabolMeetingId,
        parabolMeetingName: config.parabolMeetingName,
        errorCode: classified.code,
        errorMessage: classified.message,
        durationMs: Date.now() - startedAt,
      });
    }
  }

  private async resolvePrimaryAiCandidate(config: AutoStandupConfig): Promise<AutoStandupAiTarget> {
    const configuredEngine = this.parseValidAiEngine(config.aiEngine);
    const configuredModel = config.aiModel?.trim() || null;

    if (configuredEngine === 'GITHUB_MODELS') {
      return {
        engine: 'GITHUB_MODELS',
        connectionId: null,
        model: configuredModel ?? 'openai/gpt-4o-mini',
      };
    }

    if (configuredEngine && config.aiConnectionId && configuredModel) {
      return {
        engine: configuredEngine,
        connectionId: config.aiConnectionId,
        model: configuredModel,
      };
    }

    const resolved = await this.aiService.resolveActiveAiEngine(
      config.userId,
      configuredEngine ?? undefined,
      config.aiConnectionId ?? undefined,
    );
    return {
      engine: resolved.engine,
      connectionId: resolved.connectionId,
      model: configuredModel ?? resolved.model,
    };
  }

  private async generateAndSubmitStandup(
    config: AutoStandupConfig,
    parabolTarget: VerifiedParabolTarget,
    prsPayload: Array<{ repo: string; title: string; commits: string[] }>,
  ) {
    const userSettings = await this.settingsService.getSettings(config.userId);
    const fallbacks = this.normalizeFallbackModels(config.aiFallbackModels);
    const candidates: AutoStandupAiTarget[] = [];
    const seenKeys = new Set<string>();

    const pushCandidate = (target: AutoStandupAiTarget) => {
      const key = `${target.engine}:${target.connectionId ?? ''}:${target.model}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        candidates.push(target);
      }
    };

    try {
      const primary = await this.resolvePrimaryAiCandidate(config);
      pushCandidate(primary);
    } catch (primaryResolveErr) {
      if (fallbacks.length === 0) {
        throw primaryResolveErr;
      }
      this.logger.warn(
        `Primary AI resolution failed for config=${config.id}; trying ${fallbacks.length} fallback(s).`,
      );
    }

    for (const fb of fallbacks) {
      pushCandidate(fb);
    }

    let aiResult: Awaited<ReturnType<AiService['summarize']>> | null = null;
    let bullets: string[] = [];
    let lastError: unknown = null;

    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      try {
        const attempt = await this.aiService.summarize(
          config.userId,
          {
            prs: prsPayload,
            engine: candidate.engine,
            connectionId: candidate.connectionId ?? undefined,
            model: candidate.model,
            tone: 'STANDUP_BULLETS',
            language: userSettings.language,
            customPrompt: userSettings.customPrompt ?? undefined,
          },
          undefined,
          { saveToHistory: true },
        );

        const extracted =
          attempt.bullets && attempt.bullets.length > 0
            ? attempt.bullets
            : parseStandupBullets(attempt.rawText || '');

        if (extracted.length === 0) {
          throw new AutoStandupStageError(
            'AI_EMPTY_SUMMARY',
            'AI không tạo được nội dung gạch đầu dòng hợp lệ cho Standup.',
          );
        }

        aiResult = attempt;
        bullets = extracted;
        break;
      } catch (err) {
        lastError = err;
        const safeErr = redactTokens(err instanceof Error ? err.message : String(err));
        const hasMore = i + 1 < candidates.length;
        this.logger.warn(
          `AI attempt ${i + 1}/${candidates.length} failed (${candidate.engine}/${candidate.model}) for config=${config.id}: ${safeErr}${hasMore ? ' — switching to next fallback.' : ''}`,
        );
      }
    }

    if (!aiResult || bullets.length === 0) {
      throw (
        lastError ??
        new AutoStandupStageError(
          'AI_EMPTY_SUMMARY',
          'AI không tạo được nội dung gạch đầu dòng hợp lệ cho Standup.',
        )
      );
    }

    const rawLines = (aiResult.rawText || '')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const parabolLines = (rawLines.length > 0 ? rawLines : bullets).slice(0, 30);

    const submitResult = await this.parabolService.submitStandup(
      config.userId,
      {
        connectionId: parabolTarget.connectionId,
        meetingId: parabolTarget.meeting.id,
        promptId: parabolTarget.promptId,
        bullets: parabolLines,
        shareImmediately: config.shareImmediately,
      },
      undefined,
      { skipSubmissionLog: true },
    );

    return {
      summaryPreview: bullets.map((b) => `• ${b}`).join('\n'),
      reportHistoryId: aiResult.reportId ?? null,
      meetingId: submitResult.meetingId,
      meetingName: submitResult.meetingName,
      meetingUrl: submitResult.meetingUrl,
      responseId: submitResult.responseId,
      shared: submitResult.shared,
    };
  }

  private async verifyParabolTargetOrThrow(
    userId: string,
    connectionId: string | null,
    meetingId: string | null,
    preferredPromptId: string | null,
  ): Promise<VerifiedParabolTarget> {
    if (!meetingId?.trim()) {
      throw new AutoStandupStageError(
        'PARABOL_MEETING_NOT_SELECTED',
        'Chưa chọn meeting Parabol trong cài đặt Auto Daily Standup.',
      );
    }

    let standups;
    try {
      standups = await this.parabolService.listActiveStandups(userId, {
        connectionId: connectionId ?? undefined,
        meetingUrl: meetingId.trim(),
        forceRefresh: true,
      });
    } catch (error) {
      const classified = classifyStandupError(error);
      if (classified.code === 'PARABOL_NOT_FOUND' || classified.code === 'STANDUP_HTTP_ERROR') {
        throw new AutoStandupStageError('PARABOL_MEETING_NOT_FOUND', PARABOL_MEETING_MISSING_MSG);
      }
      throw new AutoStandupStageError(classified.code, classified.message);
    }

    if (!standups.connected) {
      throw new AutoStandupStageError(
        'PARABOL_NOT_CONNECTED',
        'Tài khoản Parabol chưa được kết nối hoặc token đã bị thu hồi.',
      );
    }

    const meeting = standups.meetings.find((item) => item.id === meetingId.trim());
    if (!meeting) {
      throw new AutoStandupStageError('PARABOL_MEETING_NOT_FOUND', PARABOL_MEETING_MISSING_MSG);
    }

    const prompt =
      (preferredPromptId ? meeting.prompts.find((p) => p.id === preferredPromptId) : undefined) ??
      meeting.prompts[0];

    if (!prompt) {
      throw new AutoStandupStageError(
        'PARABOL_PROMPT_NOT_FOUND',
        'Meeting Parabol đã chọn không có prompt hợp lệ để gửi câu trả lời.',
      );
    }

    return {
      connectionId: connectionId ?? standups.connection?.id,
      meeting,
      promptId: prompt.id,
    };
  }

  private buildSummarizePrItems(activities: ReadonlyArray<PrActivity>) {
    return activities
      .map((item) => ({
        repo: item.repo,
        title: item.title,
        commits: item.commits.map((c) => c.trim()).filter((msg) => msg.length > 0),
      }))
      .filter((item) => item.commits.length > 0);
  }

  private async acquireRunLock(
    configId: string,
    userId: string,
    runDate: string,
    source: 'CRON' | 'MANUAL',
  ): Promise<string | null> {
    const existing = await this.prisma.autoStandupRun.findUnique({
      where: { configId_runDate: { configId, runDate } },
    });

    if (!existing) {
      try {
        const created = await this.prisma.autoStandupRun.create({
          data: {
            configId,
            userId,
            runDate,
            status: 'RUNNING',
            source,
          },
        });
        return created.id;
      } catch {
        // Unique constraint race with another trigger
        return null;
      }
    }

    const isFreshRunning =
      existing.status === 'RUNNING' &&
      Date.now() - existing.updatedAt.getTime() < STALE_RUNNING_LOCK_MS;

    if (isFreshRunning) {
      if (source === 'MANUAL') {
        throw new ConflictException('Auto Daily Standup cho hôm nay đang được thực thi.');
      }
      return null;
    }

    if (source === 'CRON') {
      return null;
    }

    const updated = await this.prisma.autoStandupRun.update({
      where: { id: existing.id },
      data: {
        status: 'RUNNING',
        source,
        errorCode: null,
        errorMessage: null,
      },
    });
    return updated.id;
  }

  private async finalizeRun(
    runId: string,
    configId: string,
    userId: string,
    source: 'CRON' | 'MANUAL',
    data: {
      configName?: string;
      status: Exclude<AutoStandupRunStatus, 'RUNNING'>;
      prCount?: number;
      commitCount?: number;
      summaryPreview?: string | null;
      reportHistoryId?: string | null;
      parabolMeetingId?: string | null;
      parabolMeetingName?: string | null;
      parabolMeetingUrl?: string | null;
      parabolResponseId?: string | null;
      parabolShared?: boolean;
      errorCode?: string | null;
      errorMessage?: string | null;
      durationMs: number;
    },
  ): Promise<AutoStandupRun> {
    const now = new Date();
    const submissionSource = source === 'CRON' ? 'AUTO_CRON' : 'AUTO_MANUAL';
    const [run] = await this.prisma.$transaction([
      this.prisma.autoStandupRun.update({
        where: { id: runId },
        data: {
          status: data.status,
          ...(data.prCount !== undefined ? { prCount: data.prCount } : {}),
          ...(data.commitCount !== undefined ? { commitCount: data.commitCount } : {}),
          ...(data.summaryPreview !== undefined ? { summaryPreview: data.summaryPreview } : {}),
          ...(data.reportHistoryId !== undefined ? { reportHistoryId: data.reportHistoryId } : {}),
          ...(data.parabolMeetingId !== undefined
            ? { parabolMeetingId: data.parabolMeetingId }
            : {}),
          ...(data.parabolMeetingName !== undefined
            ? { parabolMeetingName: data.parabolMeetingName }
            : {}),
          ...(data.parabolMeetingUrl !== undefined
            ? { parabolMeetingUrl: data.parabolMeetingUrl }
            : {}),
          ...(data.parabolResponseId !== undefined
            ? { parabolResponseId: data.parabolResponseId }
            : {}),
          ...(data.parabolShared !== undefined ? { parabolShared: data.parabolShared } : {}),
          errorCode: data.errorCode ?? null,
          errorMessage: data.errorMessage ?? null,
          durationMs: data.durationMs,
        },
      }),
      this.prisma.autoStandupConfig.update({
        where: { id: configId },
        data: {
          lastRunAt: now,
          lastStatus: data.status,
          ...(data.parabolMeetingName ? { parabolMeetingName: data.parabolMeetingName } : {}),
        },
      }),
      ...(this.prisma.reportSubmission
        ? [
            this.prisma.reportSubmission.create({
              data: {
                userId,
                platform: 'PARABOL',
                source: submissionSource,
                status: data.status,
                meetingId: data.parabolMeetingId ?? null,
                meetingName: data.parabolMeetingName ?? null,
                meetingUrl: data.parabolMeetingUrl ?? null,
                responseId: data.parabolResponseId ?? null,
                shared: data.parabolShared ?? false,
                prCount: data.prCount ?? null,
                commitCount: data.commitCount ?? null,
                contentPreview: data.summaryPreview ?? null,
                errorCode: data.errorCode ?? null,
                errorMessage: data.errorMessage ?? null,
              },
            }),
          ]
        : []),
    ]);

    if (source === 'CRON' && this.pushService) {
      await this.notifyAutoStandupCronOutcome(
        userId,
        configId,
        data.configName ?? 'Daily Standup',
        run.runDate,
        data,
      );
    }

    return run;
  }

  private async notifyAutoStandupCronOutcome(
    userId: string,
    configId: string,
    configName: string,
    runDate: string,
    data: {
      status: Exclude<AutoStandupRunStatus, 'RUNNING'>;
      prCount?: number;
      commitCount?: number;
      parabolMeetingName?: string | null;
      parabolShared?: boolean;
      errorCode?: string | null;
      errorMessage?: string | null;
    },
  ): Promise<void> {
    if (!this.pushService) {
      return;
    }

    try {
      const settings = await this.settingsService.getSettings(userId);
      const pushPrefs = settings.pushPreferences ?? DEFAULT_PUSH_PREFERENCES;

      if (data.status === 'SUCCESS' && !pushPrefs.notifyOnCronSuccess) {
        return;
      }
      if (data.status === 'FAILED' && !pushPrefs.notifyOnCronFailed) {
        return;
      }
      if (data.status === 'SKIPPED_NO_ACTIVITY' && !pushPrefs.notifyOnCronSkipped) {
        return;
      }

      const isEn = settings.language === 'en';
      const meetingLabel = data.parabolMeetingName?.trim() || 'Parabol';
      const prCount = data.prCount ?? 0;
      const commitCount = data.commitCount ?? 0;
      const tag = `git-pulse-auto-standup-${configId}-${runDate}`;

      if (data.status === 'SUCCESS') {
        const title = `Git Pulse · ${configName}`;
        const body = isEn
          ? data.parabolShared
            ? `Shared standup to ${meetingLabel} (${prCount} PRs, ${commitCount} commits).`
            : `Created standup draft for ${meetingLabel} (${prCount} PRs, ${commitCount} commits).`
          : data.parabolShared
            ? `Đã chia sẻ standup lên ${meetingLabel} (${prCount} PR, ${commitCount} commit).`
            : `Đã tạo bản nháp standup cho ${meetingLabel} (${prCount} PR, ${commitCount} commit).`;

        await this.pushService.sendToUser(userId, {
          version: 1,
          app: 'git-pulse',
          eventType: 'auto_standup.completed',
          title,
          body,
          url: '/?open=history',
          tag,
          renotify: false,
          timestamp: Date.now(),
          meta: {
            configId,
            runDate,
            status: data.status,
            prCount,
            commitCount,
          },
        });
        return;
      }

      if (data.status === 'SKIPPED_NO_ACTIVITY') {
        await this.pushService.sendToUser(userId, {
          version: 1,
          app: 'git-pulse',
          eventType: 'auto_standup.skipped',
          title: `Git Pulse · ${configName}`,
          body: isEn
            ? 'No new commits or PRs found today — standup skipped.'
            : 'Không có commit/PR mới hôm nay — đã bỏ qua standup.',
          url: '/?open=auto-standup',
          tag,
          renotify: false,
          timestamp: Date.now(),
          meta: {
            configId,
            runDate,
            status: data.status,
          },
        });
        return;
      }

      const rawError = data.errorMessage ? redactTokens(data.errorMessage).slice(0, 140) : '';
      const fallbackError = isEn
        ? `Scheduled run failed (${data.errorCode ?? 'UNKNOWN_ERROR'}).`
        : `Lịch chạy tự động gặp lỗi (${data.errorCode ?? 'UNKNOWN_ERROR'}).`;

      await this.pushService.sendToUser(userId, {
        version: 1,
        app: 'git-pulse',
        eventType: 'auto_standup.failed',
        title: isEn ? `Git Pulse · ${configName} failed` : `Git Pulse · ${configName} thất bại`,
        body: rawError || fallbackError,
        url: '/?open=auto-standup',
        tag,
        renotify: true,
        timestamp: Date.now(),
        meta: {
          configId,
          runDate,
          status: data.status,
          errorCode: data.errorCode ?? null,
        },
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(
        `Failed to dispatch Web Push for AutoStandup config=${configId} user=${userId}: ${message}`,
      );
    }
  }

  private async computeReadiness(userId: string): Promise<AutoStandupReadiness> {
    const [githubCount, aiCount, parabolCount] = await Promise.all([
      this.prisma.gitAccount.count({ where: { userId, tokenStatus: 'ACTIVE' } }),
      this.prisma.aiConnection.count({ where: { userId, status: 'ACTIVE', isActive: true } }),
      this.prisma.parabolConnection.count({
        where: { userId, status: 'ACTIVE', isActive: true },
      }),
    ]);

    return {
      githubReady: githubCount > 0,
      aiReady: aiCount > 0,
      parabolReady: parabolCount > 0,
    };
  }

  private parseValidAiEngine(raw: unknown): ValidAiEngine | null {
    if (typeof raw !== 'string') return null;
    return (VALID_AI_ENGINES as readonly string[]).includes(raw) ? (raw as ValidAiEngine) : null;
  }

  private normalizeFallbackModels(
    raw: unknown,
    primary?: { engine: ValidAiEngine | null; connectionId: string | null; model: string | null },
  ): AutoStandupAiTarget[] {
    if (!Array.isArray(raw)) return [];
    const results: AutoStandupAiTarget[] = [];
    const seen = new Set<string>();
    if (primary?.engine && primary.model) {
      seen.add(`${primary.engine}:${primary.connectionId ?? ''}:${primary.model}`);
    }

    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const engine = this.parseValidAiEngine(obj.engine);
      const model = typeof obj.model === 'string' ? obj.model.trim().slice(0, 120) : '';
      if (!engine || !model) continue;
      const connectionId =
        engine === 'GITHUB_MODELS'
          ? null
          : typeof obj.connectionId === 'string' && obj.connectionId.trim()
            ? obj.connectionId.trim()
            : null;
      if (engine !== 'GITHUB_MODELS' && !connectionId) continue;

      const key = `${engine}:${connectionId ?? ''}:${model}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({ engine, connectionId, model });
      if (results.length >= 5) break;
    }

    return results;
  }

  private toConfigView(raw: AutoStandupConfig): AutoStandupConfigView {
    return {
      id: raw.id,
      name: raw.name,
      cronJobId: raw.cronJobId,
      cronJobKey: raw.cronJobKey,
      enabled: raw.enabled,
      timezone: raw.timezone,
      runTime: raw.runTime,
      weekdays: raw.weekdays,
      reportPlatform: 'PARABOL' as const,
      parabolConnectionId: raw.parabolConnectionId,
      parabolMeetingId: raw.parabolMeetingId,
      parabolMeetingName: raw.parabolMeetingName,
      parabolPromptId: raw.parabolPromptId,
      shareImmediately: raw.shareImmediately,
      includePersonal: raw.includePersonal,
      includedOrgs: raw.includedOrgs ?? [],
      aiEngine: this.parseValidAiEngine(raw.aiEngine),
      aiConnectionId: raw.aiConnectionId,
      aiModel: raw.aiModel,
      aiFallbackModels: this.normalizeFallbackModels(raw.aiFallbackModels),
      lastRunAt: raw.lastRunAt,
      lastStatus: raw.lastStatus,
    };
  }
}
