import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from './push.service';
import { WebPushPayloadV1, parseDeviceLabel } from './push.types';

jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn(),
}));

describe('PushService', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const validPayload: WebPushPayloadV1 = {
    version: 1,
    app: 'git-pulse',
    eventType: 'auto_standup.completed',
    title: 'Git Pulse · Daily Standup',
    body: 'Created standup draft (2 PRs, 4 commits).',
    url: '/?open=history',
    tag: 'git-pulse-auto-standup-cfg1-2026-12-02',
    timestamp: 1796182731000,
  };

  let mockPrisma: {
    pushSubscription: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      upsert: jest.Mock;
      updateMany: jest.Mock;
      delete: jest.Mock;
      deleteMany: jest.Mock;
    };
  };

  const makeConfig = (values: Record<string, string | undefined>): ConfigService =>
    ({
      get: jest.fn((key: string) => values[key]),
    }) as unknown as ConfigService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma = {
      pushSubscription: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        delete: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
  });

  describe('parseDeviceLabel', () => {
    it('identifies browser and OS cleanly from User-Agent', () => {
      expect(
        parseDeviceLabel(
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        ),
      ).toBe('Chrome · macOS');
      expect(
        parseDeviceLabel(
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
        ),
      ).toBe('Safari · macOS');
      expect(
        parseDeviceLabel(
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
        ),
      ).toBe('Edge · Windows');
      expect(parseDeviceLabel(undefined)).toBe('Desktop Browser');
    });
  });

  describe('graceful degradation when VAPID is missing', () => {
    it('reports disabled and skips sendToUser without errors', async () => {
      const service = new PushService(
        mockPrisma as unknown as PrismaService,
        makeConfig({ NODE_ENV: 'development' }),
      );

      expect(service.getPublicConfig()).toEqual({ enabled: false, publicKey: null });
      const report = await service.sendToUser(userId, validPayload);
      expect(report).toEqual({ attempted: 0, sent: 0, removed: 0, failed: 0 });
      expect(mockPrisma.pushSubscription.findMany).not.toHaveBeenCalled();
    });
  });

  describe('enabled Web Push lifecycle', () => {
    let service: PushService;

    beforeEach(() => {
      service = new PushService(
        mockPrisma as unknown as PrismaService,
        makeConfig({
          NODE_ENV: 'production',
          VAPID_PUBLIC_KEY: 'BPublicTestKey',
          VAPID_PRIVATE_KEY: 'PrivateTestKey',
          VAPID_SUBJECT: 'mailto:test@prism-hub.local',
        }),
      );
    });

    it('rejects non-HTTPS endpoints in production', async () => {
      await expect(
        service.upsertSubscription(userId, {
          endpoint: 'http://localhost:9999/push',
          keys: { p256dh: 'key', auth: 'auth' },
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException when removing subscription not owned by user', async () => {
      mockPrisma.pushSubscription.findFirst.mockResolvedValueOnce(null);
      await expect(service.removeSubscription(userId, 'sub-other')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('delivers notifications, auto-removes 410 Gone subscriptions, and tolerates transient errors', async () => {
      mockPrisma.pushSubscription.findMany.mockResolvedValueOnce([
        {
          id: 'sub-ok',
          endpoint: 'https://fcm.googleapis.com/fcm/send/ok',
          p256dh: 'p1',
          auth: 'a1',
        },
        {
          id: 'sub-gone',
          endpoint: 'https://fcm.googleapis.com/fcm/send/gone',
          p256dh: 'p2',
          auth: 'a2',
        },
        {
          id: 'sub-transient',
          endpoint: 'https://fcm.googleapis.com/fcm/send/err',
          p256dh: 'p3',
          auth: 'a3',
        },
      ]);

      const sendMock = webpush.sendNotification as jest.Mock;
      sendMock
        .mockResolvedValueOnce({ statusCode: 201 })
        .mockRejectedValueOnce(Object.assign(new Error('Gone'), { statusCode: 410 }))
        .mockRejectedValueOnce(Object.assign(new Error('Server Error'), { statusCode: 503 }));

      const report = await service.sendToUser(userId, validPayload);

      expect(report).toEqual({ attempted: 3, sent: 1, removed: 1, failed: 1 });
      expect(mockPrisma.pushSubscription.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['sub-ok'] } },
        data: { lastUsedAt: expect.any(Date) },
      });
      expect(mockPrisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['sub-gone'] } },
      });
    });
  });
});
