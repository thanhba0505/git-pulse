import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { AutoStandupConfig, AutoStandupRun } from '@prisma/client';
import { parseStandupBullets } from '../ai/ai-provider.helpers';
import { AiService } from '../ai/ai.service';
import { redactTokens } from '../common/token-redactor.util';
import { GitHubService, PrActivity } from '../github/github.service';
import { parseParabolMeetingId } from '../parabol/parabol.helpers';
import { ParabolStandupMeeting } from '../parabol/parabol.client';
import { ParabolService } from '../parabol/parabol.service';
import { PrismaService } from '../prisma/prisma.service';
import { S2SService } from '../s2s/s2s.service';
import { SettingsService } from '../settings/settings.service';
import {
  AutoStandupStageError,
  buildOptimalCronSchedule,
  classifyStandupError,
  DEFAULT_AUTO_STANDUP_TIME,
  DEFAULT_AUTO_STANDUP_TIMEZONE,
  DEFAULT_AUTO_STANDUP_WEEKDAYS,
  getLocalTimeParts,
  isScheduleDue,
  isValidIanaTimezone,
} from './auto-standup.schedule.util';
import { UpdateAutoStandupConfigDto } from './dto/auto-standup.dto';

export const AUTO_STANDUP_CRON_JOB_KEY = 'daily-standup-tick';
export const AUTO_STANDUP_CRON_ENDPOINT = '/internal/cron/daily-standup-tick';

const MAX_USERS_PER_TICK = 5;
const TICK_TIME_BUDGET_MS = 22_000;
const STALE_RUNNING_LOCK_MS = 3 * 60 * 1000;
const PARABOL_MEETING_MISSING_MSG =
  'Meeting Parabol đã chọn không còn tồn tại hoặc đã kết thúc. Vui lòng chọn meeting khác trong Cài đặt.';

export type AutoStandupRunStatus = 'RUNNING' | 'SUCCESS' | 'SKIPPED_NO_ACTIVITY' | 'FAILED';

export interface AutoStandupReadiness {
  githubReady: boolean;
  aiReady: boolean;
  parabolReady: boolean;
  parabolMeetingSelected: boolean;
}

export type ReportPlatformType = 'PARABOL';

export interface AutoStandupConfigView {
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
  config: AutoStandupConfigView;
  readiness: AutoStandupReadiness;
  cronSync?: CronSyncStatus;
}

export interface CronTickSummary {
  checked: number;
  due: number;
  executed: number;
  succeeded: number;
  skippedNoActivity: number;
  alreadyProcessed: number;
  failed: number;
  deferred: number;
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
  ) {}

  async getWorkspaceState(userId: string): Promise<AutoStandupWorkspaceState> {
    const [rawConfig, readiness] = await Promise.all([
      this.prisma.autoStandupConfig.findUnique({ where: { userId } }),
      this.computeReadiness(userId),
    ]);

    return {
      config: this.toConfigView(rawConfig),
      readiness: {
        ...readiness,
        parabolMeetingSelected: Boolean(rawConfig?.parabolMeetingId),
      },
    };
  }

  async updateConfig(
    userId: string,
    dto: UpdateAutoStandupConfigDto,
  ): Promise<AutoStandupWorkspaceState> {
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
          'Vui lòng chọn một cuộc họp Standup trên Parabol trước khi bật Auto Daily Standup.',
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

    await this.prisma.autoStandupConfig.upsert({
      where: { userId },
      update: {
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
      },
      create: {
        userId,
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
      },
    });

    const cronSync = await this.syncCronJobWithGateway();
    const state = await this.getWorkspaceState(userId);
    return {
      ...state,
      cronSync,
    };
  }

  /**
   * Registers or updates the shared tick job on Central Gateway Cron Broker.
   */
  async syncCronJobWithGateway(): Promise<CronSyncStatus> {
    const activeConfigs = await this.prisma.autoStandupConfig.findMany({
      where: { enabled: true },
      select: { timezone: true, runTime: true, weekdays: true },
    });

    const cronSecret = process.env.CRON_SECRET?.trim();
    const isProduction = process.env.NODE_ENV === 'production';

    if (!cronSecret) {
      this.logger.warn(
        'CRON_SECRET is not set; registering Central Gateway cron job without X-Cron-Secret header.',
      );
    }

    try {
      const payload: Record<string, unknown> = {
        jobKey: AUTO_STANDUP_CRON_JOB_KEY,
        title: 'Git Pulse — Auto Daily Standup Tick',
        endpointPath: AUTO_STANDUP_CRON_ENDPOINT,
        httpMethod: 'POST',
        schedule: buildOptimalCronSchedule(activeConfigs),
        timeoutSeconds: 30,
        saveResponses: true,
        ...(cronSecret ? { headers: { 'X-Cron-Secret': cronSecret } } : {}),
      };

      // When no user has enabled Auto Standup, explicitly pause the remote job.
      // When >= 1 user is active in production, enable immediately; locally let Gateway keep local URLs disabled.
      if (activeConfigs.length === 0) {
        payload.enabled = false;
      } else if (isProduction) {
        payload.enabled = true;
      }

      const result = await this.s2sService.call<{ enabled?: boolean; targetUrl?: string }>(
        'central-gateway',
        '/cron/jobs',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );

      return {
        synced: true,
        enabled: result?.enabled ?? null,
        targetUrl: result?.targetUrl,
      };
    } catch (error) {
      const safeMsg = redactTokens(error instanceof Error ? error.message : String(error));
      this.logger.warn(`Failed to sync daily-standup cron job with Central Gateway: ${safeMsg}`);
      return {
        synced: false,
        enabled: null,
        error: safeMsg,
      };
    }
  }

  /**
   * Manually triggers today's Auto Daily Standup execution for the authenticated user.
   */
  async runNowForUser(userId: string): Promise<AutoStandupRun> {
    const config = await this.prisma.autoStandupConfig.findUnique({ where: { userId } });
    if (!config) {
      throw new BadRequestException(
        'Vui lòng lưu cấu hình Auto Daily Standup (chọn meeting Parabol) trước khi chạy.',
      );
    }

    const parts = getLocalTimeParts(new Date(), config.timezone);
    return this.executeForUser(config, parts.localDate, parts.dayStartUtc, 'MANUAL');
  }

  /**
   * Executes one scheduled tick across all due users within Vercel's timeout budget.
   */
  async runScheduledTick(now = new Date()): Promise<CronTickSummary> {
    const startedAt = Date.now();
    const configs = await this.prisma.autoStandupConfig.findMany({
      where: { enabled: true },
      orderBy: [{ lastRunAt: 'asc' }, { updatedAt: 'asc' }],
    });

    const summary: CronTickSummary = {
      checked: configs.length,
      due: 0,
      executed: 0,
      succeeded: 0,
      skippedNoActivity: 0,
      alreadyProcessed: 0,
      failed: 0,
      deferred: 0,
      durationMs: 0,
    };

    const dueItems: Array<{
      config: AutoStandupConfig;
      localDate: string;
      dayStartUtc: Date;
    }> = [];

    for (const config of configs) {
      const check = isScheduleDue(config, now);
      if (check.due) {
        dueItems.push({
          config,
          localDate: check.localDate,
          dayStartUtc: check.dayStartUtc,
        });
      }
    }

    summary.due = dueItems.length;

    for (let i = 0; i < dueItems.length; i += 1) {
      const item = dueItems[i];
      const elapsedMs = Date.now() - startedAt;

      if (summary.executed >= MAX_USERS_PER_TICK || elapsedMs >= TICK_TIME_BUDGET_MS) {
        summary.deferred += dueItems.length - i;
        break;
      }

      const existing = await this.prisma.autoStandupRun.findUnique({
        where: {
          userId_runDate: {
            userId: item.config.userId,
            runDate: item.localDate,
          },
        },
      });

      if (existing) {
        summary.alreadyProcessed += 1;
        continue;
      }

      summary.executed += 1;
      const run = await this.executeForUser(item.config, item.localDate, item.dayStartUtc, 'CRON');

      if (run.status === 'SUCCESS') {
        summary.succeeded += 1;
      } else if (run.status === 'SKIPPED_NO_ACTIVITY') {
        summary.skippedNoActivity += 1;
      } else if (run.status === 'FAILED') {
        summary.failed += 1;
      }
    }

    summary.durationMs = Date.now() - startedAt;
    return summary;
  }

  private async executeForUser(
    config: AutoStandupConfig,
    runDate: string,
    dayStartUtc: Date,
    source: 'CRON' | 'MANUAL',
  ): Promise<AutoStandupRun> {
    const startedAt = Date.now();
    const runId = await this.acquireRunLock(config.userId, runDate, source);

    if (!runId) {
      const existing = await this.prisma.autoStandupRun.findUniqueOrThrow({
        where: {
          userId_runDate: {
            userId: config.userId,
            runDate,
          },
        },
      });
      return existing;
    }

    try {
      // 1. Validate selected Parabol target upfront (fail clearly if meeting no longer exists)
      const parabolTarget = await this.verifyParabolTargetOrThrow(
        config.userId,
        config.parabolConnectionId,
        config.parabolMeetingId,
        config.parabolPromptId,
      );

      // 2. Fetch GitHub activity starting from local midnight
      const activities = await this.githubService.fetchActivity(
        config.userId,
        dayStartUtc.toISOString(),
      );

      const prsPayload = this.buildSummarizePrItems(activities);
      const commitCount = prsPayload.reduce((acc, item) => acc + item.commits.length, 0);

      if (commitCount === 0) {
        return await this.finalizeRun(runId, config.userId, source, {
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

      return await this.finalizeRun(runId, config.userId, source, {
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
        `AutoStandup run failed for user=${config.userId} date=${runDate} [${classified.code}]: ${classified.message}`,
      );

      return await this.finalizeRun(runId, config.userId, source, {
        status: 'FAILED',
        parabolMeetingId: config.parabolMeetingId,
        parabolMeetingName: config.parabolMeetingName,
        errorCode: classified.code,
        errorMessage: classified.message,
        durationMs: Date.now() - startedAt,
      });
    }
  }

  private async generateAndSubmitStandup(
    config: AutoStandupConfig,
    parabolTarget: VerifiedParabolTarget,
    prsPayload: Array<{ repo: string; title: string; commits: string[] }>,
  ) {
    const resolvedAi = await this.aiService.resolveActiveAiEngine(config.userId);
    const userSettings = await this.settingsService.getSettings(config.userId);
    const aiResult = await this.aiService.summarize(
      config.userId,
      {
        prs: prsPayload,
        engine: resolvedAi.engine,
        connectionId: resolvedAi.connectionId,
        model: resolvedAi.model,
        tone: 'STANDUP_BULLETS',
        language: userSettings.language,
        customPrompt: userSettings.customPrompt ?? undefined,
      },
      undefined,
      { saveToHistory: true },
    );

    const bullets =
      aiResult.bullets && aiResult.bullets.length > 0
        ? aiResult.bullets
        : parseStandupBullets(aiResult.rawText || '');

    if (bullets.length === 0) {
      throw new AutoStandupStageError(
        'AI_EMPTY_SUMMARY',
        'AI không tạo được nội dung gạch đầu dòng hợp lệ cho Standup.',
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
    userId: string,
    runDate: string,
    source: 'CRON' | 'MANUAL',
  ): Promise<string | null> {
    const existing = await this.prisma.autoStandupRun.findUnique({
      where: { userId_runDate: { userId, runDate } },
    });

    if (!existing) {
      try {
        const created = await this.prisma.autoStandupRun.create({
          data: {
            userId,
            runDate,
            status: 'RUNNING',
            source,
          },
        });
        return created.id;
      } catch {
        // Unique constraint race with another tick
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
    userId: string,
    source: 'CRON' | 'MANUAL',
    data: {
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
      this.prisma.autoStandupConfig.updateMany({
        where: { userId },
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

    return run;
  }

  private async computeReadiness(
    userId: string,
  ): Promise<Omit<AutoStandupReadiness, 'parabolMeetingSelected'>> {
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

  private toConfigView(raw: AutoStandupConfig | null): AutoStandupConfigView {
    if (!raw) {
      return {
        enabled: false,
        timezone: DEFAULT_AUTO_STANDUP_TIMEZONE,
        runTime: DEFAULT_AUTO_STANDUP_TIME,
        weekdays: [...DEFAULT_AUTO_STANDUP_WEEKDAYS],
        reportPlatform: 'PARABOL',
        parabolConnectionId: null,
        parabolMeetingId: null,
        parabolMeetingName: null,
        parabolPromptId: null,
        shareImmediately: false,
        lastRunAt: null,
        lastStatus: null,
      };
    }

    return {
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
      lastRunAt: raw.lastRunAt,
      lastStatus: raw.lastStatus,
    };
  }
}
