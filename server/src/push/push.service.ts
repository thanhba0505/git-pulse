import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';
import { UpsertPushSubscriptionDto } from './dto/push-subscription.dto';
import {
  PushDeliveryReport,
  PushPublicConfig,
  PushSubscriptionSummary,
  WebPushPayloadV1,
  parseDeviceLabel,
} from './push.types';

const DEFAULT_ICON_PATH = '/icons/push-192.png';
const DEFAULT_BADGE_PATH = '/icons/badge-72.png';

function extractHttpStatusCode(error: unknown): number | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }
  const candidate = (error as { statusCode?: unknown }).statusCode;
  return typeof candidate === 'number' ? candidate : null;
}

function isAllowedPushEndpoint(rawEndpoint: string, isProd: boolean): boolean {
  try {
    const parsed = new URL(rawEndpoint);
    if (parsed.protocol === 'https:') {
      return true;
    }
    if (!isProd && parsed.protocol === 'http:') {
      return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    }
    return false;
  } catch {
    return false;
  }
}

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly publicKey: string | null;
  private readonly enabled: boolean;
  private readonly isProduction: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.isProduction = this.configService.get<string>('NODE_ENV') === 'production';

    const vapidPublicKey = this.configService.get<string>('VAPID_PUBLIC_KEY')?.trim() || '';
    const vapidPrivateKey = this.configService.get<string>('VAPID_PRIVATE_KEY')?.trim() || '';
    const vapidSubject =
      this.configService.get<string>('VAPID_SUBJECT')?.trim() || 'mailto:admin@prism-hub.local';

    if (vapidPublicKey && vapidPrivateKey) {
      try {
        webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
        this.publicKey = vapidPublicKey;
        this.enabled = true;
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'Invalid VAPID configuration';
        this.logger.warn(`Web Push disabled due to invalid VAPID keys: ${message}`);
        this.publicKey = null;
        this.enabled = false;
      }
    } else {
      this.logger.warn(
        'VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY not configured — Web Push notifications are disabled.',
      );
      this.publicKey = null;
      this.enabled = false;
    }
  }

  getPublicConfig(): PushPublicConfig {
    return {
      enabled: this.enabled,
      publicKey: this.enabled ? this.publicKey : null,
    };
  }

  async listSubscriptions(userId: string): Promise<PushSubscriptionSummary[]> {
    const rows = await this.prisma.pushSubscription.findMany({
      where: { userId, isActive: true },
      orderBy: { updatedAt: 'desc' },
    });

    return rows.map((row) => ({
      id: row.id,
      deviceLabel: row.deviceLabel,
      endpoint: row.endpoint,
      lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async upsertSubscription(
    userId: string,
    dto: UpsertPushSubscriptionDto,
    userAgent?: string,
  ): Promise<PushSubscriptionSummary> {
    if (!this.enabled) {
      throw new BadRequestException('Web Push chưa được cấu hình VAPID trên máy chủ.');
    }

    const endpoint = dto.endpoint.trim();
    if (!isAllowedPushEndpoint(endpoint, this.isProduction)) {
      throw new BadRequestException('Push endpoint không hợp lệ (bắt buộc HTTPS).');
    }

    const sanitizedUa = userAgent ? userAgent.trim().slice(0, 255) : null;
    const deviceLabel = (dto.deviceLabel?.trim() || parseDeviceLabel(sanitizedUa)).slice(0, 120);

    const record = await this.prisma.pushSubscription.upsert({
      where: { endpoint },
      update: {
        userId,
        p256dh: dto.keys.p256dh.trim(),
        auth: dto.keys.auth.trim(),
        deviceLabel,
        userAgent: sanitizedUa,
        isActive: true,
      },
      create: {
        userId,
        endpoint,
        p256dh: dto.keys.p256dh.trim(),
        auth: dto.keys.auth.trim(),
        deviceLabel,
        userAgent: sanitizedUa,
        isActive: true,
      },
    });

    return {
      id: record.id,
      deviceLabel: record.deviceLabel,
      endpoint: record.endpoint,
      lastUsedAt: record.lastUsedAt ? record.lastUsedAt.toISOString() : null,
      createdAt: record.createdAt.toISOString(),
    };
  }

  async removeSubscription(userId: string, subscriptionId: string): Promise<{ deleted: true }> {
    const existing = await this.prisma.pushSubscription.findFirst({
      where: { id: subscriptionId, userId },
    });

    if (!existing) {
      throw new NotFoundException('Không tìm thấy đăng ký thông báo cho thiết bị này.');
    }

    await this.prisma.pushSubscription.delete({
      where: { id: existing.id },
    });

    return { deleted: true };
  }

  async sendToUser(
    userId: string,
    payload: WebPushPayloadV1,
    options?: { targetEndpoint?: string },
  ): Promise<PushDeliveryReport> {
    if (!this.enabled) {
      return { attempted: 0, sent: 0, removed: 0, failed: 0 };
    }

    const targetEndpoint = options?.targetEndpoint?.trim();
    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: {
        userId,
        isActive: true,
        ...(targetEndpoint ? { endpoint: targetEndpoint } : {}),
      },
    });

    if (subscriptions.length === 0) {
      return { attempted: 0, sent: 0, removed: 0, failed: 0 };
    }

    const normalizedPayload: WebPushPayloadV1 = {
      ...payload,
      version: 1,
      app: 'git-pulse',
      icon: payload.icon ?? DEFAULT_ICON_PATH,
      badge: payload.badge ?? DEFAULT_BADGE_PATH,
      renotify: payload.renotify ?? false,
      timestamp: payload.timestamp || Date.now(),
    };
    const serialized = JSON.stringify(normalizedPayload);

    const succeededIds: string[] = [];
    const staleIds: string[] = [];
    let failedCount = 0;

    await Promise.allSettled(
      subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            serialized,
            { TTL: 3600 },
          );
          succeededIds.push(sub.id);
        } catch (error: unknown) {
          const statusCode = extractHttpStatusCode(error);
          if (statusCode === 404 || statusCode === 410) {
            staleIds.push(sub.id);
            return;
          }
          failedCount += 1;
          const message = error instanceof Error ? error.message : 'Push delivery failed';
          this.logger.warn(
            `Web Push delivery failed for user=${userId} sub=${sub.id} status=${statusCode ?? 'unknown'}: ${message}`,
          );
        }
      }),
    );

    if (succeededIds.length > 0) {
      await this.prisma.pushSubscription.updateMany({
        where: { id: { in: succeededIds } },
        data: { lastUsedAt: new Date() },
      });
    }

    if (staleIds.length > 0) {
      await this.prisma.pushSubscription.deleteMany({
        where: { id: { in: staleIds } },
      });
    }

    return {
      attempted: subscriptions.length,
      sent: succeededIds.length,
      removed: staleIds.length,
      failed: failedCount,
    };
  }

  async sendTestNotification(
    userId: string,
    targetEndpoint?: string,
    language: 'vi' | 'en' = 'vi',
  ): Promise<PushDeliveryReport> {
    if (!this.enabled) {
      throw new BadRequestException('Web Push chưa được cấu hình VAPID trên máy chủ.');
    }

    const isEn = language === 'en';
    const payload: WebPushPayloadV1 = {
      version: 1,
      app: 'git-pulse',
      eventType: 'push.test',
      title: isEn ? 'Git Pulse · Notifications Ready' : 'Git Pulse · Thông báo đã sẵn sàng',
      body: isEn
        ? 'Desktop alerts for scheduled Auto Standup jobs are active on this browser.'
        : 'Thông báo desktop cho Auto Standup tự động đã hoạt động trên trình duyệt này.',
      url: '/?open=auto-standup',
      tag: `git-pulse-push-test-${Date.now()}`,
      renotify: true,
      timestamp: Date.now(),
    };

    return this.sendToUser(userId, payload, { targetEndpoint });
  }
}
