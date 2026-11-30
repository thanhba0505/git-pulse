import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AiService } from '../ai/ai.service';
import { GitHubService } from '../github/github.service';
import { ParabolService } from '../parabol/parabol.service';
import { PrismaService } from '../prisma/prisma.service';
import { S2SService } from '../s2s/s2s.service';
import { SettingsService } from '../settings/settings.service';
import { AutoStandupService } from './auto-standup.service';

describe('AutoStandupService', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const baseConfigRecord = {
    id: 'cfg-1',
    userId,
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
    lastRunAt: null,
    lastStatus: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  let mockPrisma: {
    autoStandupConfig: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      upsert: jest.Mock;
      count: jest.Mock;
      updateMany: jest.Mock;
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
  let service: AutoStandupService;

  beforeEach(() => {
    mockPrisma = {
      autoStandupConfig: {
        findUnique: jest.fn().mockResolvedValue(baseConfigRecord),
        findMany: jest.fn().mockResolvedValue([baseConfigRecord]),
        upsert: jest.fn().mockResolvedValue(baseConfigRecord),
        count: jest.fn().mockResolvedValue(1),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      autoStandupRun: {
        findUnique: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({ id: 'run-1', status: 'RUNNING' }),
        update: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
          id: 'run-1',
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
        enabled: false,
        targetUrl: 'http://localhost:6101/api/v1/internal/cron/daily-standup-tick',
      }),
    };

    service = new AutoStandupService(
      mockPrisma as unknown as PrismaService,
      mockGitHub as unknown as GitHubService,
      mockAi as unknown as AiService,
      mockParabol as unknown as ParabolService,
      mockSettings as unknown as SettingsService,
      mockS2S as unknown as S2SService,
    );
  });

  it('auto-syncs Central Gateway cron job when saving enabled config', async () => {
    const result = await service.updateConfig(userId, {
      enabled: true,
      timezone: 'Asia/Ho_Chi_Minh',
      runTime: '20:00',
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
      expect.objectContaining({ method: 'POST' }),
    );
    expect(result.cronSync?.synced).toBe(true);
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

    await service.updateConfig(userId, {
      enabled: true,
      timezone: 'Asia/Ho_Chi_Minh',
      runTime: '20:00',
      weekdays: [1, 2, 3, 4, 5],
      parabolMeetingId: 'meeting-123',
      parabolPromptId: 'prompt-2',
      shareImmediately: false,
    });

    expect(mockPrisma.autoStandupConfig.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ parabolPromptId: 'prompt-2' }),
        create: expect.objectContaining({ parabolPromptId: 'prompt-2' }),
      }),
    );

    mockPrisma.autoStandupConfig.findUnique.mockResolvedValueOnce({
      ...baseConfigRecord,
      parabolPromptId: 'prompt-2',
    });

    await service.runNowForUser(userId);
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
      service.updateConfig(userId, {
        enabled: true,
        timezone: 'Asia/Ho_Chi_Minh',
        runTime: '20:00',
        weekdays: [1, 2, 3, 4, 5],
        parabolMeetingId: 'deleted-meeting',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('runs end-to-end scheduled tick and avoids duplicate runs on same local date', async () => {
    const fridayAt2000Utc7 = new Date('2026-11-27T13:00:00.000Z');
    const firstTick = await service.runScheduledTick(fridayAt2000Utc7);

    expect(firstTick).toMatchObject({
      checked: 1,
      due: 1,
      executed: 1,
      succeeded: 1,
      skippedNoActivity: 0,
      alreadyProcessed: 0,
      failed: 0,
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

    // Second tick same day -> idempotency skips user
    mockPrisma.autoStandupRun.findUnique.mockResolvedValueOnce({
      id: 'run-1',
      status: 'SUCCESS',
    });
    const secondTick = await service.runScheduledTick(fridayAt2000Utc7);
    expect(secondTick.alreadyProcessed).toBe(1);
    expect(secondTick.executed).toBe(0);
  });

  it('marks SKIPPED_NO_ACTIVITY without invoking AI or Parabol when user has 0 commits today', async () => {
    mockGitHub.fetchActivity.mockResolvedValueOnce([]);
    const run = await service.runNowForUser(userId);

    expect(run.status).toBe('SKIPPED_NO_ACTIVITY');
    expect(mockAi.summarize).not.toHaveBeenCalled();
    expect(mockParabol.submitStandup).not.toHaveBeenCalled();
  });

  it('marks FAILED with clear error when Parabol meeting no longer exists during execution', async () => {
    mockParabol.listActiveStandups.mockRejectedValueOnce(
      new NotFoundException('Parabol meeting not found or has ended.'),
    );
    const run = await service.runNowForUser(userId);

    expect(run.status).toBe('FAILED');
    expect(run.errorCode).toBe('PARABOL_MEETING_NOT_FOUND');
    expect(run.errorMessage).toContain('Meeting Parabol');
    expect(mockGitHub.fetchActivity).not.toHaveBeenCalled();
  });
});
