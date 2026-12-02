export interface WebPushPayloadV1 {
  version: 1;
  app: 'git-pulse';
  eventType: string;
  title: string;
  body: string;
  url: string;
  tag: string;
  icon?: string;
  badge?: string;
  renotify?: boolean;
  timestamp: number;
  meta?: Record<string, string | number | boolean | null>;
}

export interface PushPublicConfig {
  enabled: boolean;
  publicKey: string | null;
}

export interface PushSubscriptionSummary {
  id: string;
  deviceLabel: string;
  endpoint: string;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface PushDeliveryReport {
  attempted: number;
  sent: number;
  removed: number;
  failed: number;
}

export function parseDeviceLabel(userAgent?: string | null): string {
  if (!userAgent || userAgent.trim().length === 0) {
    return 'Desktop Browser';
  }

  const ua = userAgent;
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) {
    browser = 'Edge';
  } else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) {
    browser = 'Opera';
  } else if (/Firefox\//i.test(ua)) {
    browser = 'Firefox';
  } else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) {
    browser = 'Chrome';
  } else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) {
    browser = 'Safari';
  }

  let os = 'Desktop';
  if (/Macintosh|Mac OS X/i.test(ua)) {
    os = 'macOS';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
  } else if (/Android/i.test(ua)) {
    os = 'Android';
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    os = 'iOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  return `${browser} · ${os}`;
}
