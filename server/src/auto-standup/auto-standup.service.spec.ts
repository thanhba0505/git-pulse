import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AiService } from '../ai/ai.service';
import { GitHubService } from '../github/github.service';
import { ParabolService } from '../parabol/parabol.service';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { S2SService } from '../s2s/s2s.service';
import { SettingsService } from '../settings/settings.service';
import { AutoStandupService } from './auto-standup.service';

describe('AutoStandupService', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const configId = '22222222-2222-4222-8222-222222222222';
  const baseConfigRecord = {
    id: configId,
    userId,
    name: 'Daily Team Standup',
    cronJobId: 'gw-cron-1',
    cronJobKey: `standup-${configId}`,
    enabled: true,
    timezone: 'Asia/Ho_Chi_Minh',
    runTime: '20:00',
    weekdays: [1, 2, 3, 4, 5],
    reportPlatform: 'PARABOL',
    parabolConnectionId: 'pbl-conn-1',
    parabolMeetingId: 'meeting-123',
    parabolMeetingName: 'Daily Team Standup',
    parabolPromptId: 'prompt-1',
    shareImmediately: false,
    includePersonal: true,
    includedOrgs: [] as string[],
    aiEngine: null as string | null,
    aiConnectionId: null as string | null,
    aiModel: null as string | null,
    aiFallbackModels: [] as Array<{ engine: string; connectionId: string | null; model: string }>,
    lastRunAt: null,
    lastStatus: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  let mockPrisma: {
    autoStandupConfig: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
      count: jest.Mock;
    };
    autoStandupRun: {
      findUnique: jest.Mock;
      findUniqueOrThrow: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    gitAccount: { count: jest.Mock };
    aiConnection: { count: jest.Mock };
    parabolConnection: { count: jest.Mock };
    $transaction: jest.Mock;
  };
  let mockGitHub: { fetchActivity: jest.Mock };
  let mockAi: { resolveActiveAiEngine: jest.Mock; summarize: jest.Mock };
  let mockParabol: { listActiveStandups: jest.Mock; submitStandup: jest.Mock };
  let mockSettings: { getSettings: jest.Mock };
  let mockS2S: { call: jest.Mock };
  let mockPush: { sendToUser: jest.Mock };
  let service: AutoStandupService;

  beforeEach(() => {
    mockPrisma = {
      autoStandupConfig: {
        findUnique: jest.fn().mockResolvedValue(baseConfigRecord),
        findMany: jest.fn().mockResolvedValue([baseConfigRecord]),
        create: jest.fn().mockResolvedValue(baseConfigRecord),
        update: jest.fn().mockResolvedValue(baseConfigRecord),
        delete: jest.fn().mockResolvedValue(baseConfigRecord),
        count: jest.fn().mockResolvedValue(1),
      },
      autoStandupRun: {
        findUnique: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'run-1', status: 'RUNNING' }),
        update: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
          id: 'run-1',
          configId,
          userId,
          runDate: '2026-11-27',
          ...data,
        })),
      },
      gitAccount: { count: jest.fn().mockResolvedValue(1) },
      aiConnection: { count: jest.fn().mockResolvedValue(1) },
      parabolConnection: { count: jest.fn().mockResolvedValue(1) },
      $transaction: jest
        .fn()
        .mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    };

    mockGitHub = {
      fetchActivity: jest.fn().mockResolvedValue([
        {
          repo: 'acme/api',
          title: 'feat: add endpoint',
          commits: ['feat: implement handler'],
        },
      ]),
    };

    mockAi = {
      resolveActiveAiEngine: jest.fn().mockResolvedValue({
        engine: 'GOOGLE_GEMINI',
        connectionId: 'ai-conn-1',
        model: 'gemini-2.5-flash',
      }),
      summarize: jest.fn().mockResolvedValue({
        success: true,
        reportId: 'rep-1',
        bullets: ['Completed endpoint handler in acme/api'],
        rawText: '• Completed endpoint handler in acme/api',
        modelUsed: 'gemini-2.5-flash',
        engine: 'GOOGLE_GEMINI',
      }),
    };

    mockParabol = {
      listActiveStandups: jest.fn().mockResolvedValue({
        connected: true,
        connection: { id: 'pbl-conn-1' },
        meetings: [
          {
            id: 'meeting-123',
            name: 'Daily Team Standup',
            teamId: 'team-1',
            teamName: 'Core',
            createdAt: '2026-11-27T01:00:00.000Z',
            prompts: [
              { id: 'prompt-1', question: 'What did you do?', description: '', sortOrder: '0' },
            ],
            viewerResponses: [],
          },
        ],
      }),
      submitStandup: jest.fn().mockResolvedValue({
        success: true,
        responseId: 'resp-1',
        meetingId: 'meeting-123',
        meetingName: 'Daily Team Standup',
        meetingUrl: 'https://action.parabol.co/meet/meeting-123',
        promptId: 'prompt-1',
        shared: false,
        sharedAt: null,
      }),
    };

    mockSettings = {
      getSettings: jest.fn().mockResolvedValue({ language: 'vi', customPrompt: null }),
    };

    mockS2S = {
      call: jest.fn().mockResolvedValue({
        id: 'gw-cron-1',
        enabled: false,
        targetUrl: `http://localhost:6101/api/v1/internal/cron/daily-standup/${configId}`,
      }),
    };

    mockPush = {
      sendToUser: jest.fn().mockResolvedValue({ attempted: 1, sent: 1, removed: 0, failed: 0 }),
    };

    service = new AutoStandupService(
      mockPrisma as unknown as PrismaService,
      mockGitHub as unknown as GitHubService,
      mockAi as unknown as AiService,
      mockParabol as unknown as ParabolService,
      mockSettings as unknown as SettingsService,
      mockS2S as unknown as S2SService,
      mockPush as unknown as PushService,
    );
  });

  it('creates a dedicated Central Gateway cron job when creating an enabled standup job', async () => {
    const result = await service.createJob(userId, {
      name: 'Morning Standup',
      enabled: true,
      timezone: 'Asia/Ho_Chi_Minh',
      runTime: '09:30',
      weekdays: [1, 2, 3, 4, 5],
      parabolMeetingId: 'meeting-123',
      shareImmediately: true,
    });

    expect(mockParabol.listActiveStandups).toHaveBeenCalledWith(userId, {
      connectionId: undefined,
      meetingUrl: 'meeting-123',
      forceRefresh: true,
    });
    expect(mockS2S.call).toHaveBeenCalledWith(
      'central-gateway',
      '/cron/jobs',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining(`/internal/cron/daily-standup/${configId}`),
      }),
    );
    expect(result.cronSync?.synced).toBe(true);
    expect(result.jobs).toHaveLength(1);
  });

  it('deletes the Gateway cron job before removing the local standup job', async () => {
    mockS2S.call
      .mockResolvedValueOnce({ deleted: true, id: 'gw-cron-1' })
      .mockResolvedValueOnce([{ id: 'gw-legacy-1', jobKey: 'daily-standup-tick' }])
      .mockResolvedValueOnce({ deleted: true, id: 'gw-legacy-1' });

    await service.deleteJob(userId, configId);

    expect(mockS2S.call).toHaveBeenCalledWith('central-gateway', '/cron/jobs/gw-cron-1', {
      method: 'DELETE',
    });
    expect(mockS2S.call).toHaveBeenCalledWith('central-gateway', '/cron/jobs/gw-legacy-1', {
      method: 'DELETE',
    });
    expect(mockPrisma.autoStandupConfig.delete).toHaveBeenCalledWith({
      where: { id: configId },
    });
  });

  it('falls back to Gateway jobKey lookup when deleting a migrated config without cronJobId', async () => {
    mockPrisma.autoStandupConfig.findUnique.mockResolvedValueOnce({
      ...baseConfigRecord,
      cronJobId: null,
    });
    mockS2S.call
      .mockResolvedValueOnce([
        { id: 'gw-migrated-1', jobKey: `standup-${configId}` },
        { id: 'gw-other', jobKey: 'standup-other' },
      ])
      .mockResolvedValueOnce({ deleted: true, id: 'gw-migrated-1' });

    await service.deleteJob(userId, configId);

    expect(mockS2S.call).toHaveBeenCalledWith('central-gateway', '/cron/jobs/gw-migrated-1', {
      method: 'DELETE',
    });
    expect(mockPrisma.autoStandupConfig.delete).toHaveBeenCalledWith({
      where: { id: configId },
    });
  });

  it('persists explicit parabolPromptId selection and submits to that prompt on execution', async () => {
    mockParabol.listActiveStandups.mockResolvedValue({
      connected: true,
      connection: { id: 'pbl-conn-1' },
      meetings: [
        {
          id: 'meeting-123',
          name: 'Daily Team Standup',
          teamId: 'team-1',
          teamName: 'Core',
          createdAt: '2026-11-27T01:00:00.000Z',
          prompts: [
            {
              id: 'prompt-1',
              question: 'What did you do yesterday?',
              description: '',
              sortOrder: '0',
            },
            {
              id: 'prompt-2',
              question: 'What will you do today?',
              description: '',
              sortOrder: '1',
            },
          ],
          viewerResponses: [],
        },
      ],
    });

    await service.updateJob(userId, configId, {
      enabled: true,
      timezone: 'Asia/Ho_Chi_Minh',
      runTime: '20:00',
      weekdays: [1, 2, 3, 4, 5],
      parabolMeetingId: 'meeting-123',
      parabolPromptId: 'prompt-2',
      shareImmediately: false,
    });

    expect(mockPrisma.autoStandupConfig.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: configId },
        data: expect.objectContaining({ parabolPromptId: 'prompt-2' }),
      }),
    );

    mockPrisma.autoStandupConfig.findUnique.mockResolvedValueOnce({
      ...baseConfigRecord,
      parabolPromptId: 'prompt-2',
    });

    await service.runNowForJob(userId, configId);
    expect(mockParabol.submitStandup).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        meetingId: 'meeting-123',
        promptId: 'prompt-2',
      }),
      undefined,
      { skipSubmissionLog: true },
    );
  });

  it('rejects enabling Auto Standup when selected Parabol meeting is missing', async () => {
    mockParabol.listActiveStandups.mockRejectedValueOnce(
      new NotFoundException('Parabol meeting not found or has ended.'),
    );

    await expect(
      service.createJob(userId, {
        enabled: true,
        timezone: 'Asia/Ho_Chi_Minh',
        runTime: '20:00',
        weekdays: [1, 2, 3, 4, 5],
        parabolMeetingId: 'deleted-meeting',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('runs a specific job by ID end-to-end and avoids duplicate runs on same local date', async () => {
    const fridayAt2000Utc7 = new Date('2026-11-27T13:00:00.000Z');
    const firstRun = await service.runJobById(configId, fridayAt2000Utc7);

    expect(firstRun).toMatchObject({
      configId,
      executed: true,
      status: 'SUCCESS',
    });
    expect(mockAi.summarize).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        language: 'vi',
        tone: 'STANDUP_BULLETS',
      }),
      undefined,
      { saveToHistory: true },
    );
    expect(mockParabol.submitStandup).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        meetingId: 'meeting-123',
        promptId: 'prompt-1',
        shareImmediately: false,
      }),
      undefined,
      { skipSubmissionLog: true },
    );

    // Second trigger same day -> idempotency skips job
    mockPrisma.autoStandupRun.findUnique.mockResolvedValueOnce({
      id: 'run-1',
      status: 'SUCCESS',
    });
    const secondRun = await service.runJobById(configId, fridayAt2000Utc7);
    expect(secondRun).toMatchObject({
      configId,
      executed: false,
      reason: 'already_processed',
      status: 'SUCCESS',
    });
  });

  it('marks SKIPPED_NO_ACTIVITY without invoking AI or Parabol when user has 0 commits today', async () => {
    mockGitHub.fetchActivity.mockResolvedValueOnce([]);
    const run = await service.runNowForJob(userId, configId);

    expect(run.status).toBe('SKIPPED_NO_ACTIVITY');
    expect(mockAi.summarize).not.toHaveBeenCalled();
    expect(mockParabol.submitStandup).not.toHaveBeenCalled();
  });

  it('marks FAILED with clear error when Parabol meeting no longer exists during execution', async () => {
    mockParabol.listActiveStandups.mockRejectedValueOnce(
      new NotFoundException('Parabol meeting not found or has ended.'),
    );
    const run = await service.runNowForJob(userId, configId);

    expect(run.status).toBe('FAILED');
    expect(run.errorCode).toBe('PARABOL_MEETING_NOT_FOUND');
    expect(run.errorMessage).toContain('Meeting Parabol');
    expect(mockGitHub.fetchActivity).not.toHaveBeenCalled();
  });

  it('passes per-job GitHub scope overrides and falls back to secondary AI models on error', async () => {
    mockPrisma.autoStandupConfig.findUnique.mockResolvedValueOnce({
      ...baseConfigRecord,
      includePersonal: false,
      includedOrgs: ['nanocohub'],
      aiEngine: 'GROQ',
      aiConnectionId: 'groq-conn-1',
      aiModel: 'llama-3.3-70b-versatile',
      aiFallbackModels: [
        {
          engine: 'GOOGLE_GEMINI',
          connectionId: 'gemini-conn-1',
          model: 'gemini-2.5-flash',
        },
      ],
    });

    mockAi.summarize
      .mockRejectedValueOnce(new BadRequestException('Groq rate limit exceeded'))
      .mockResolvedValueOnce({
        success: true,
        reportId: 'rep-fallback',
        bullets: ['Completed task via Gemini fallback'],
        rawText: '• Completed task via Gemini fallback',
        modelUsed: 'gemini-2.5-flash',
        engine: 'GOOGLE_GEMINI',
      });

    const run = await service.runNowForJob(userId, configId);

    expect(mockGitHub.fetchActivity).toHaveBeenCalledWith(userId, expect.any(String), undefined, {
      includePersonal: false,
      includedOrgs: ['nanocohub'],
    });
    expect(mockAi.summarize).toHaveBeenCalledTimes(2);
    expect(mockAi.summarize).toHaveBeenNthCalledWith(
      1,
      userId,
      expect.objectContaining({
        engine: 'GROQ',
        connectionId: 'groq-conn-1',
        model: 'llama-3.3-70b-versatile',
      }),
      undefined,
      { saveToHistory: true },
    );
    expect(mockAi.summarize).toHaveBeenNthCalledWith(
      2,
      userId,
      expect.objectContaining({
        engine: 'GOOGLE_GEMINI',
        connectionId: 'gemini-conn-1',
        model: 'gemini-2.5-flash',
      }),
      undefined,
      { saveToHistory: true },
    );
    expect(run.status).toBe('SUCCESS');
    expect(mockParabol.submitStandup).toHaveBeenCalledTimes(1);
    expect(mockPush.sendToUser).not.toHaveBeenCalled();
  });

  it('dispatches Web Push notification when scheduled CRON run succeeds and honors skip preference', async () => {
    const fridayAt20h = new Date('2026-11-27T13:00:00.000Z'); // 20:00 Asia/Ho_Chi_Minh (Friday)
    const cronResult = await service.runJobById(configId, fridayAt20h);

    expect(cronResult.executed).toBe(true);
    expect(cronResult.status).toBe('SUCCESS');
    expect(mockPush.sendToUser).toHaveBeenCalledWith(
      userId,
      expect.objectContaining({
        version: 1,
        app: 'git-pulse',
        eventType: 'auto_standup.completed',
        url: '/?open=history',
        tag: `git-pulse-auto-standup-${configId}-2026-11-27`,
      }),
    );

    mockPush.sendToUser.mockClear();
    mockGitHub.fetchActivity.mockResolvedValueOnce([]);
    const skippedResult = await service.runJobById(configId, fridayAt20h);
    expect(skippedResult.status).toBe('SKIPPED_NO_ACTIVITY');
    expect(mockPush.sendToUser).not.toHaveBeenCalled();
  });
});
