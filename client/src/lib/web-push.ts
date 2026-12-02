export interface SerializedPushSubscription {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export function isWebPushSupported(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window &&
    window.isSecureContext
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isWebPushSupported()) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);

  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function ensurePushServiceWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  return registration;
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushSupported()) {
    return null;
  }
  const existingReg = await navigator.serviceWorker.getRegistration('/');
  if (!existingReg) {
    return null;
  }
  return existingReg.pushManager.getSubscription();
}

export function serializePushSubscription(
  subscription: PushSubscription,
): SerializedPushSubscription {
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh ?? '';
  const auth = json.keys?.auth ?? '';

  if (!subscription.endpoint || !p256dh || !auth) {
    throw new Error('Trình duyệt không trả về khóa mã hóa Push hợp lệ.');
  }

  return {
    endpoint: subscription.endpoint,
    keys: {
      p256dh,
      auth,
    },
  };
}

export async function subscribeBrowserToPush(
  vapidPublicKey: string,
): Promise<SerializedPushSubscription> {
  if (!isWebPushSupported()) {
    throw new Error('Trình duyệt hiện tại không hỗ trợ Web Push.');
  }

  const permission =
    Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();

  if (permission !== 'granted') {
    throw new Error('PERMISSION_DENIED');
  }

  const registration = await ensurePushServiceWorker();
  const existing = await registration.pushManager.getSubscription();

  if (existing) {
    return serializePushSubscription(existing);
  }

  const applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
  const created = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  });

  return serializePushSubscription(created);
}

export async function unsubscribeBrowserFromPush(): Promise<string | null> {
  const current = await getCurrentPushSubscription();
  if (!current) {
    return null;
  }
  const endpoint = current.endpoint;
  await current.unsubscribe();
  return endpoint;
}

export function detectBrowserAndOsSettingsHint(): string {
  if (typeof navigator === 'undefined') {
    return 'System Settings → Notifications';
  }
  const ua = navigator.userAgent;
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

  if (/Macintosh|Mac OS X/i.test(ua)) {
    return `System Settings → Notifications → ${browser}`;
  }
  if (/Windows/i.test(ua)) {
    return `Settings → System → Notifications → ${browser}`;
  }
  return `OS Notification Settings → ${browser}`;
}

export interface PushDeliveryWaiter {
  promise: Promise<boolean>;
  cancel: () => void;
}

export function waitForPushTestDelivery(timeoutMs = 6500): PushDeliveryWaiter {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return {
      promise: Promise.resolve(false),
      cancel: () => undefined,
    };
  }

  let settled = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let listener: ((event: MessageEvent) => void) | null = null;

  const cleanup = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (listener) {
      navigator.serviceWorker.removeEventListener('message', listener);
      listener = null;
    }
  };

  let resolvePromise: (value: boolean) => void = () => undefined;

  const promise = new Promise<boolean>((resolve) => {
    resolvePromise = resolve;

    listener = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; eventType?: unknown } | null;
      if (data && data.type === 'GIT_PULSE_PUSH_DELIVERED' && data.eventType === 'push.test') {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(true);
      }
    };

    navigator.serviceWorker.addEventListener('message', listener);
    timerId = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(false);
    }, timeoutMs);
  });

  return {
    promise,
    cancel: () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolvePromise(false);
    },
  };
}
