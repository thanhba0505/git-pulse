'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  Laptop,
  Loader2,
  Send,
  Trash2,
} from 'lucide-react';
import { useTranslation } from '../../i18n';
import { api } from '../../lib/api';
import {
  PushDeliveryWaiter,
  detectBrowserAndOsSettingsHint,
  ensurePushServiceWorker,
  getCurrentPushSubscription,
  getNotificationPermission,
  isWebPushSupported,
  serializePushSubscription,
  subscribeBrowserToPush,
  unsubscribeBrowserFromPush,
  waitForPushTestDelivery,
} from '../../lib/web-push';
import { PushPreferences, PushSubscriptionSummary } from '../../types';
import { ToggleSwitchRow } from '../ui/ToggleSwitchRow';
import { useToast } from '../ui/Toast';

const DEFAULT_PUSH_PREFS: PushPreferences = {
  notifyOnCronSuccess: true,
  notifyOnCronFailed: true,
  notifyOnCronSkipped: false,
};

interface PushNotificationsSectionProps {
  isOpen: boolean;
  isActiveTab: boolean;
  onError: (message: string | null) => void;
}

export function PushNotificationsSection({
  isOpen,
  isActiveTab,
  onError,
}: PushNotificationsSectionProps) {
  const { dict, t, locale } = useTranslation();
  const { showToast } = useToast();

  const [isLoading, setIsLoading] = useState(false);
  const [serverEnabled, setServerEnabled] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission(),
  );
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [subscriptions, setSubscriptions] = useState<PushSubscriptionSummary[]>([]);
  const [prefs, setPrefs] = useState<PushPreferences>(DEFAULT_PUSH_PREFS);

  const [isTogglingBrowser, setIsTogglingBrowser] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testOutcome, setTestOutcome] = useState<'delivered' | 'timeout' | null>(null);
  const [savingPrefKey, setSavingPrefKey] = useState<keyof PushPreferences | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const activeWaiterRef = useRef<PushDeliveryWaiter | null>(null);

  useEffect(() => {
    return () => {
      activeWaiterRef.current?.cancel();
      activeWaiterRef.current = null;
    };
  }, []);

  const loadState = useCallback(async () => {
    setIsLoading(true);
    try {
      const browserSupported = isWebPushSupported();
      const browserPerm = getNotificationPermission();
      setPermission(browserPerm);

      const [publicConfig, subRes, settingsRes, browserSub] = await Promise.all([
        api.push.getVapidPublicKey(),
        api.push.listSubscriptions(),
        api.settings.get(),
        browserSupported ? getCurrentPushSubscription().catch(() => null) : Promise.resolve(null),
      ]);

      setServerEnabled(publicConfig.enabled);
      setVapidPublicKey(publicConfig.publicKey);
      setPrefs(settingsRes.pushPreferences ?? DEFAULT_PUSH_PREFS);

      const activeEndpoint = browserSub?.endpoint ?? null;
      setCurrentEndpoint(activeEndpoint);

      // Re-sync existing granted browser subscription if server DB doesn't have it yet
      if (
        publicConfig.enabled &&
        browserPerm === 'granted' &&
        browserSub &&
        !subRes.subscriptions.some((item) => item.endpoint === browserSub.endpoint)
      ) {
        try {
          const serialized = serializePushSubscription(browserSub);
          const synced = await api.push.upsertSubscription(serialized);
          setSubscriptions([synced.subscription, ...subRes.subscriptions]);
          return;
        } catch {
          // Non-fatal; render fetched subscriptions as-is
        }
      }

      setSubscriptions(subRes.subscriptions);
    } catch (err) {
      onError(err instanceof Error ? err.message : dict.settingsModal.pushActionError);
    } finally {
      setIsLoading(false);
    }
  }, [dict.settingsModal.pushActionError, onError]);

  useEffect(() => {
    if (!isOpen || !isActiveTab) return;
    void loadState();
  }, [isOpen, isActiveTab, loadState]);

  const currentRegisteredSub =
    currentEndpoint !== null
      ? (subscriptions.find((item) => item.endpoint === currentEndpoint) ?? null)
      : null;
  const isEnabledOnThisBrowser = permission === 'granted' && currentRegisteredSub !== null;

  const handleEnableOnThisBrowser = async () => {
    if (!vapidPublicKey || !serverEnabled) return;
    onError(null);
    setIsTogglingBrowser(true);
    try {
      const serialized = await subscribeBrowserToPush(vapidPublicKey);
      const res = await api.push.upsertSubscription(serialized);
      setPermission(getNotificationPermission());
      setCurrentEndpoint(res.subscription.endpoint);
      setSubscriptions((prev) => [
        res.subscription,
        ...prev.filter((item) => item.id !== res.subscription.id),
      ]);
      showToast({ title: dict.settingsModal.pushEnabledToast, variant: 'success' });
    } catch (err) {
      const nextPermission = getNotificationPermission();
      setPermission(nextPermission);
      if (err instanceof Error && err.message === 'PERMISSION_DENIED') {
        onError(dict.settingsModal.pushStatusDeniedHint);
      } else {
        onError(err instanceof Error ? err.message : dict.settingsModal.pushActionError);
      }
    } finally {
      setIsTogglingBrowser(false);
    }
  };

  const handleDisableOnThisBrowser = async () => {
    onError(null);
    setIsTogglingBrowser(true);
    try {
      const unsubscribedEndpoint = await unsubscribeBrowserFromPush();
      const targetSub =
        currentRegisteredSub ??
        (unsubscribedEndpoint
          ? (subscriptions.find((item) => item.endpoint === unsubscribedEndpoint) ?? null)
          : null);

      if (targetSub) {
        await api.push.removeSubscription(targetSub.id);
        setSubscriptions((prev) => prev.filter((item) => item.id !== targetSub.id));
      }
      setCurrentEndpoint(null);
      setTestOutcome(null);
      showToast({ title: dict.settingsModal.pushDisabledToast, variant: 'info' });
    } catch (err) {
      onError(err instanceof Error ? err.message : dict.settingsModal.pushActionError);
    } finally {
      setIsTogglingBrowser(false);
    }
  };

  const handleSendTest = async () => {
    if (!currentEndpoint) return;
    onError(null);
    setTestOutcome(null);
    setIsTesting(true);
    activeWaiterRef.current?.cancel();

    try {
      await ensurePushServiceWorker()
        .then((reg) => reg.update())
        .catch(() => undefined);

      const waiter = waitForPushTestDelivery(6500);
      activeWaiterRef.current = waiter;

      const res = await api.push.sendTest(currentEndpoint);
      if (res.report.sent === 0) {
        waiter.cancel();
        activeWaiterRef.current = null;
        showToast({ title: dict.settingsModal.pushTestNoTargetToast, variant: 'info' });
        void loadState();
        return;
      }

      const deliveredToSw = await waiter.promise;
      activeWaiterRef.current = null;

      if (deliveredToSw) {
        setTestOutcome('delivered');
        showToast({ title: dict.settingsModal.pushTestSentToast, variant: 'success' });
      } else {
        setTestOutcome('timeout');
        showToast({ title: dict.settingsModal.pushTestTimeoutToast, variant: 'info' });
      }
      void loadState();
    } catch (err) {
      activeWaiterRef.current?.cancel();
      activeWaiterRef.current = null;
      onError(err instanceof Error ? err.message : dict.settingsModal.pushActionError);
    } finally {
      setIsTesting(false);
    }
  };

  const handleTogglePreference = async (key: keyof PushPreferences, checked: boolean) => {
    onError(null);
    const previous = prefs;
    const next: PushPreferences = { ...prefs, [key]: checked };
    setPrefs(next);
    setSavingPrefKey(key);
    try {
      const updated = await api.settings.update({ pushPreferences: next });
      if (updated.pushPreferences) {
        setPrefs(updated.pushPreferences);
      }
      showToast({ title: dict.settingsModal.pushPrefsSavedToast, variant: 'success' });
    } catch (err) {
      setPrefs(previous);
      onError(err instanceof Error ? err.message : dict.settingsModal.pushActionError);
    } finally {
      setSavingPrefKey(null);
    }
  };

  const handleRemoveDevice = async (sub: PushSubscriptionSummary) => {
    onError(null);
    setRemovingId(sub.id);
    try {
      if (sub.endpoint === currentEndpoint) {
        await unsubscribeBrowserFromPush().catch(() => null);
        setCurrentEndpoint(null);
      }
      await api.push.removeSubscription(sub.id);
      setSubscriptions((prev) => prev.filter((item) => item.id !== sub.id));
      showToast({ title: dict.settingsModal.pushDeviceRemovedToast, variant: 'info' });
    } catch (err) {
      onError(err instanceof Error ? err.message : dict.settingsModal.pushActionError);
    } finally {
      setRemovingId(null);
    }
  };

  const formatTimestamp = (iso: string | null): string => {
    if (!iso) return dict.settingsModal.pushNeverNotified;
    try {
      return new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : 'en-US', {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  const isSupported = permission !== 'unsupported';

  return (
    <section className="space-y-3 pt-2 border-t border-slate-700/70">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-slate-300">
            <BellRing className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
            <span>{dict.settingsModal.pushSectionTitle}</span>
          </h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            {dict.settingsModal.pushSectionDesc}
          </p>
        </div>
      </div>

      {/* Browser status & action bar */}
      <div className="rounded-xl bg-[#253349]/65 border border-slate-600/75 p-4 space-y-3">
        {isLoading ? (
          <div className="flex items-center gap-2 text-xs text-slate-400 py-1">
            <Loader2 className="w-4 h-4 animate-spin text-sky-400" aria-hidden="true" />
            <span>{dict.common.loading}</span>
          </div>
        ) : !isSupported ? (
          <div className="flex items-center gap-2.5 text-xs text-amber-300">
            <BellOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{dict.settingsModal.pushStatusUnsupported}</span>
          </div>
        ) : !serverEnabled ? (
          <div className="flex items-center gap-2.5 text-xs text-amber-300">
            <BellOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{dict.settingsModal.pushStatusServerDisabled}</span>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                {isEnabledOnThisBrowser ? (
                  <>
                    <CheckCircle2
                      className="w-4 h-4 text-emerald-400 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium text-emerald-300">
                      {dict.settingsModal.pushStatusActive}
                    </span>
                  </>
                ) : permission === 'denied' ? (
                  <>
                    <BellOff className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-medium text-rose-300">
                      {dict.settingsModal.pushStatusDenied}
                    </span>
                  </>
                ) : (
                  <>
                    <Bell className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-medium text-slate-300">
                      {dict.settingsModal.pushStatusInactive}
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isEnabledOnThisBrowser ? (
                  <>
                    <button
                      type="button"
                      disabled={isTesting || isTogglingBrowser}
                      onClick={() => void handleSendTest()}
                      className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1.5 rounded-lg text-xs font-medium text-sky-200 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isTesting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {isTesting
                          ? dict.settingsModal.pushTestingBtn
                          : dict.settingsModal.pushTestBtn}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={isTogglingBrowser || isTesting}
                      onClick={() => void handleDisableOnThisBrowser()}
                      className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-rose-200 bg-slate-800/80 hover:bg-rose-500/15 border border-slate-600/80 hover:border-rose-400/35 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isTogglingBrowser ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {isTogglingBrowser
                          ? dict.settingsModal.pushDisablingBtn
                          : dict.settingsModal.pushDisableBtn}
                      </span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={isTogglingBrowser || permission === 'denied'}
                    onClick={() => void handleEnableOnThisBrowser()}
                    className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-sky-500 hover:bg-sky-400 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {isTogglingBrowser ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {isTogglingBrowser
                        ? dict.settingsModal.pushEnablingBtn
                        : dict.settingsModal.pushEnableBtn}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {permission === 'denied' && (
              <p className="text-xs text-rose-300/90 bg-rose-500/10 border border-rose-400/25 rounded-lg px-3 py-2 leading-relaxed">
                {dict.settingsModal.pushStatusDeniedHint}
              </p>
            )}

            {testOutcome === 'delivered' && (
              <div className="flex items-start gap-2 text-xs text-sky-200 bg-sky-500/10 border border-sky-400/25 rounded-lg px-3 py-2 leading-relaxed">
                <CheckCircle2
                  className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>
                  {t(dict.settingsModal.pushTestDeliveredHint, {
                    osSettings: detectBrowserAndOsSettingsHint(),
                  })}
                </span>
              </div>
            )}

            {testOutcome === 'timeout' && (
              <div className="flex items-start gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-lg px-3 py-2 leading-relaxed">
                <AlertTriangle
                  className="w-4 h-4 text-amber-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{dict.settingsModal.pushTestTimeoutHint}</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Per-outcome notification preferences */}
      <div className="rounded-xl bg-[#1E293B]/80 border border-slate-700/80 divide-y divide-slate-700/70">
        <ToggleSwitchRow
          id="push-pref-cron-success"
          label={dict.settingsModal.pushNotifySuccessLabel}
          description={dict.settingsModal.pushNotifySuccessDesc}
          checked={prefs.notifyOnCronSuccess}
          disabled={savingPrefKey === 'notifyOnCronSuccess'}
          onChange={(checked) => void handleTogglePreference('notifyOnCronSuccess', checked)}
        />
        <ToggleSwitchRow
          id="push-pref-cron-failed"
          label={dict.settingsModal.pushNotifyFailedLabel}
          description={dict.settingsModal.pushNotifyFailedDesc}
          checked={prefs.notifyOnCronFailed}
          disabled={savingPrefKey === 'notifyOnCronFailed'}
          onChange={(checked) => void handleTogglePreference('notifyOnCronFailed', checked)}
        />
        <ToggleSwitchRow
          id="push-pref-cron-skipped"
          label={dict.settingsModal.pushNotifySkippedLabel}
          description={dict.settingsModal.pushNotifySkippedDesc}
          checked={prefs.notifyOnCronSkipped}
          disabled={savingPrefKey === 'notifyOnCronSkipped'}
          onChange={(checked) => void handleTogglePreference('notifyOnCronSkipped', checked)}
        />
      </div>

      {/* Connected browsers / devices list */}
      <div className="space-y-2">
        <div className="space-y-0.5">
          <h4 className="text-xs font-medium text-slate-300">
            {t(dict.settingsModal.pushDevicesLabel, { count: subscriptions.length })}
          </h4>
          <p className="text-xs text-slate-400">{dict.settingsModal.pushDevicesHint}</p>
        </div>

        {subscriptions.length === 0 ? (
          <div className="rounded-xl bg-[#1E293B]/60 border border-slate-700/70 px-4 py-3 text-xs text-slate-400">
            {dict.settingsModal.pushDevicesEmpty}
          </div>
        ) : (
          <ul className="space-y-2">
            {subscriptions.map((sub) => {
              const isCurrent = sub.endpoint === currentEndpoint;
              const isRemoving = removingId === sub.id;
              return (
                <li
                  key={sub.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#253349]/55 border border-slate-600/70 px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Laptop className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium text-slate-200 truncate">
                          {sub.deviceLabel}
                        </span>
                        {isCurrent && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-400/30">
                            {dict.settingsModal.pushCurrentBrowserBadge}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                        {dict.settingsModal.pushLastNotifiedLabel}:{' '}
                        {formatTimestamp(sub.lastUsedAt)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isRemoving}
                    aria-label={t(dict.settingsModal.pushRemoveDeviceAria, {
                      device: sub.deviceLabel,
                    })}
                    onClick={() => void handleRemoveDevice(sub)}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isRemoving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
