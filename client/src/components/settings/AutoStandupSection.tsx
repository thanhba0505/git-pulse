'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AutoStandupConfig,
  AutoStandupRun,
  AutoStandupRunStatus,
  ParabolConnectionSummary,
  ParabolStandupMeeting,
} from '../../types';
import { useTranslation } from '../../i18n';
import { api } from '../../lib/api';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Select, SelectOption } from '../ui/Select';
import { useToast } from '../ui/Toast';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Clock,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  Save,
  XCircle,
} from 'lucide-react';

interface AutoStandupSectionProps {
  isOpen: boolean;
  isActiveTab: boolean;
  hasActiveGithub: boolean;
  hasActiveAi: boolean;
  parabolConnections: readonly ParabolConnectionSummary[];
  onError: (message: string | null) => void;
}

const TIME_SLOTS: readonly SelectOption<string>[] = Array.from({ length: 96 }, (_, idx) => {
  const hour = String(Math.floor(idx / 4)).padStart(2, '0');
  const minute = String((idx % 4) * 15).padStart(2, '0');
  const value = `${hour}:${minute}`;
  return { value, label: value };
});

const COMMON_TIMEZONES = [
  'Asia/Ho_Chi_Minh',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'UTC',
  'Europe/London',
  'America/Los_Angeles',
  'America/New_York',
] as const;

const DEFAULT_CONFIG: AutoStandupConfig = {
  enabled: false,
  timezone: 'Asia/Ho_Chi_Minh',
  runTime: '20:00',
  weekdays: [1, 2, 3, 4, 5],
  parabolConnectionId: null,
  parabolMeetingId: null,
  parabolMeetingName: null,
  parabolPromptId: null,
  shareImmediately: false,
  lastRunAt: null,
  lastStatus: null,
};

function renderRunStatusBadge(
  status: AutoStandupRunStatus,
  labels: {
    success: string;
    skipped: string;
    failed: string;
    running: string;
  },
) {
  if (status === 'SUCCESS') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
        <Check className="w-3 h-3" aria-hidden="true" />
        {labels.success}
      </span>
    );
  }
  if (status === 'SKIPPED_NO_ACTIVITY') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-slate-500/15 text-slate-300 border border-slate-500/30 shrink-0">
        {labels.skipped}
      </span>
    );
  }
  if (status === 'FAILED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30 shrink-0">
        <XCircle className="w-3 h-3" aria-hidden="true" />
        {labels.failed}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
      {labels.running}
    </span>
  );
}

export function AutoStandupSection({
  isOpen,
  isActiveTab,
  hasActiveGithub,
  hasActiveAi,
  parabolConnections,
  onError,
}: AutoStandupSectionProps) {
  const { dict } = useTranslation();
  const { showToast } = useToast();

  const activeParabolConn = useMemo(
    () =>
      parabolConnections.find((c) => c.isActive && c.status === 'ACTIVE') ??
      parabolConnections.find((c) => c.status === 'ACTIVE') ??
      null,
    [parabolConnections],
  );

  const [config, setConfig] = useState<AutoStandupConfig>(DEFAULT_CONFIG);
  const [runs, setRuns] = useState<AutoStandupRun[]>([]);
  const [meetings, setMeetings] = useState<ParabolStandupMeeting[]>([]);
  const [meetingsLoaded, setMeetingsLoaded] = useState(false);

  const [isLoadingState, setIsLoadingState] = useState(false);
  const [isLoadingMeetings, setIsLoadingMeetings] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isRunningNow, setIsRunningNow] = useState(false);

  const loadWorkspaceState = useCallback(async () => {
    setIsLoadingState(true);
    try {
      const state = await api.autoStandup.getState();
      setConfig(state.config);
      setRuns(state.runs);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load Auto Daily Standup state.');
    } finally {
      setIsLoadingState(false);
    }
  }, [onError]);

  const loadMeetings = useCallback(
    async (refresh = false) => {
      if (!activeParabolConn) {
        setMeetings([]);
        setMeetingsLoaded(true);
        return;
      }
      setIsLoadingMeetings(true);
      try {
        const res = await api.parabol.listStandups({
          connectionId: activeParabolConn.id,
          refresh,
        });
        setMeetings(res.meetings);
        setMeetingsLoaded(true);
      } catch {
        setMeetings([]);
        setMeetingsLoaded(true);
      } finally {
        setIsLoadingMeetings(false);
      }
    },
    [activeParabolConn],
  );

  useEffect(() => {
    if (!isOpen || !isActiveTab) return;
    void loadWorkspaceState();
  }, [isOpen, isActiveTab, loadWorkspaceState]);

  useEffect(() => {
    if (!isOpen || !isActiveTab) return;
    void loadMeetings(false);
  }, [isOpen, isActiveTab, loadMeetings]);

  const timezoneOptions = useMemo<SelectOption<string>[]>(() => {
    const set = new Set<string>(COMMON_TIMEZONES);
    if (config.timezone) set.add(config.timezone);
    return Array.from(set).map((tz) => ({ value: tz, label: tz }));
  }, [config.timezone]);

  const meetingOptions = useMemo<SelectOption<string>[]>(() => {
    const opts: SelectOption<string>[] = meetings.map((m) => ({
      value: m.id,
      label: m.name,
      description: m.teamName,
    }));

    if (config.parabolMeetingId && !meetings.some((m) => m.id === config.parabolMeetingId)) {
      opts.unshift({
        value: config.parabolMeetingId,
        label: config.parabolMeetingName || config.parabolMeetingId,
        badge: dict.settingsModal.autoStandupStatusFailed,
        badgeTone: 'rose',
      });
    }
    return opts;
  }, [
    meetings,
    config.parabolMeetingId,
    config.parabolMeetingName,
    dict.settingsModal.autoStandupStatusFailed,
  ]);

  const isSelectedMeetingMissing = Boolean(
    meetingsLoaded &&
    activeParabolConn &&
    config.parabolMeetingId &&
    !meetings.some((m) => m.id === config.parabolMeetingId),
  );

  const toggleWeekday = (day: number) => {
    setConfig((prev) => {
      const exists = prev.weekdays.includes(day);
      if (exists && prev.weekdays.length === 1) {
        return prev;
      }
      const next = exists
        ? prev.weekdays.filter((d) => d !== day)
        : [...prev.weekdays, day].sort((a, b) => a - b);
      return { ...prev, weekdays: next };
    });
  };

  const handleSelectMeeting = (meetingId: string) => {
    const selected = meetings.find((m) => m.id === meetingId);
    setConfig((prev) => ({
      ...prev,
      parabolConnectionId: activeParabolConn?.id ?? prev.parabolConnectionId,
      parabolMeetingId: meetingId,
      parabolMeetingName: selected?.name ?? prev.parabolMeetingName,
      parabolPromptId: selected?.prompts[0]?.id ?? null,
    }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    onError(null);
    try {
      const saved = await api.autoStandup.updateConfig({
        enabled: config.enabled,
        timezone: config.timezone,
        runTime: config.runTime,
        weekdays: config.weekdays,
        parabolConnectionId: activeParabolConn?.id ?? config.parabolConnectionId ?? null,
        parabolMeetingId: config.parabolMeetingId,
        parabolMeetingName: config.parabolMeetingName,
        parabolPromptId: config.parabolPromptId,
        shareImmediately: config.shareImmediately,
      });
      setConfig(saved.config);
      setRuns(saved.runs);

      if (saved.cronSync && !saved.cronSync.synced) {
        showToast({ title: dict.settingsModal.autoStandupCronSyncErrorToast, variant: 'error' });
      } else {
        showToast({ title: dict.settingsModal.autoStandupSavedToast, variant: 'success' });
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save Auto Daily Standup settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRunNow = async () => {
    setIsRunningNow(true);
    onError(null);
    try {
      const { run } = await api.autoStandup.runNow();
      setRuns((prev) => [run, ...prev.filter((item) => item.id !== run.id)].slice(0, 15));
      if (run.status === 'SUCCESS') {
        showToast({ title: dict.settingsModal.autoStandupRunSuccessToast, variant: 'success' });
      } else if (run.status === 'SKIPPED_NO_ACTIVITY') {
        showToast({ title: dict.settingsModal.autoStandupRunSkippedToast, variant: 'info' });
      } else if (run.status === 'FAILED') {
        showToast({ title: dict.settingsModal.autoStandupRunFailedToast, variant: 'error' });
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to trigger Auto Daily Standup.');
    } finally {
      setIsRunningNow(false);
    }
  };

  const readinessItems = [
    { label: dict.settingsModal.autoStandupReadinessGithub, ok: hasActiveGithub },
    { label: dict.settingsModal.autoStandupReadinessAi, ok: hasActiveAi },
    { label: dict.settingsModal.autoStandupReadinessParabol, ok: Boolean(activeParabolConn) },
    {
      label: dict.settingsModal.autoStandupReadinessMeeting,
      ok: Boolean(config.parabolMeetingId) && !isSelectedMeetingMissing,
    },
  ];

  const isBusy = isSaving || isRunningNow;

  return (
    <section id="settings-auto-standup" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400">
          {dict.settingsModal.autoStandupSection}
        </h3>
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border shrink-0 ${
            config.enabled
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              : 'bg-slate-600/25 text-slate-300 border-slate-500/35'
          }`}
        >
          {config.enabled
            ? dict.settingsModal.autoStandupActiveBadge
            : dict.settingsModal.autoStandupPausedBadge}
        </span>
      </div>

      <div className="rounded-xl bg-[#1B273B]/75 border border-slate-600/75 p-4 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400 shrink-0 mt-0.5"
              aria-hidden="true"
            >
              <CalendarClock className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-100">
                {dict.settingsModal.autoStandupTitle}
              </div>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                {dict.settingsModal.autoStandupDesc}
              </p>
            </div>
          </div>

          {isLoadingState && (
            <Loader2 className="w-4 h-4 animate-spin text-sky-400 shrink-0" aria-hidden="true" />
          )}
        </div>

        {/* Readiness pills */}
        <div className="flex flex-wrap gap-1.5">
          {readinessItems.map((item) => (
            <span
              key={item.label}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border ${
                item.ok
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/25'
              }`}
            >
              {item.ok ? (
                <Check className="w-3 h-3" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
              )}
              <span>{item.label}</span>
            </span>
          ))}
        </div>

        {/* Master switch */}
        <div className="rounded-xl bg-[#253349]/60 border border-slate-600/70 px-4 py-3 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <label
              htmlFor="settings-auto-standup-enabled"
              className="block text-xs font-medium text-slate-200 cursor-pointer"
            >
              {dict.settingsModal.autoStandupEnabledLabel}
            </label>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              {dict.settingsModal.autoStandupEnabledDesc}
            </p>
          </div>
          <button
            id="settings-auto-standup-enabled"
            type="button"
            role="switch"
            aria-checked={config.enabled}
            disabled={isBusy}
            onClick={() => setConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              config.enabled
                ? 'bg-sky-500 border-sky-400'
                : 'bg-slate-700 border-slate-500 hover:border-slate-400'
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                config.enabled ? 'translate-x-5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Schedule & Timezone */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            id="auto-standup-runtime"
            label={dict.settingsModal.autoStandupRunTimeLabel}
            value={config.runTime}
            options={TIME_SLOTS}
            onChange={(runTime) => setConfig((prev) => ({ ...prev, runTime }))}
            disabled={isBusy}
          />
          <Select
            id="auto-standup-timezone"
            label={dict.settingsModal.autoStandupTimezoneLabel}
            value={config.timezone}
            options={timezoneOptions}
            onChange={(timezone) => setConfig((prev) => ({ ...prev, timezone }))}
            disabled={isBusy}
          />
        </div>

        {/* Weekdays */}
        <div className="space-y-2">
          <span className="block text-xs font-medium text-slate-300">
            {dict.settingsModal.autoStandupWeekdaysLabel}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {dict.settingsModal.autoStandupWeekdayLabels.map((label, idx) => {
              const dayNum = idx + 1;
              const selected = config.weekdays.includes(dayNum);
              return (
                <button
                  key={dayNum}
                  type="button"
                  aria-pressed={selected}
                  disabled={isBusy}
                  onClick={() => toggleWeekday(dayNum)}
                  className={`min-w-[40px] min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                    selected
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                      : 'bg-[#253349]/55 text-slate-400 border-slate-600/75 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Target Parabol Meeting */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">
              {dict.settingsModal.autoStandupMeetingLabel}
            </span>
            <button
              type="button"
              disabled={!activeParabolConn || isLoadingMeetings || isBusy}
              onClick={() => void loadMeetings(true)}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-45"
            >
              <RefreshCw
                className={`w-3 h-3 ${isLoadingMeetings ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{dict.settingsModal.autoStandupRefreshMeetingsBtn}</span>
            </button>
          </div>

          <Select
            id="auto-standup-parabol-meeting"
            value={config.parabolMeetingId ?? ''}
            options={meetingOptions}
            onChange={handleSelectMeeting}
            disabled={!activeParabolConn || isBusy}
            placeholder={dict.settingsModal.autoStandupMeetingPlaceholder}
          />

          {meetingsLoaded && activeParabolConn && meetings.length === 0 && (
            <p className="text-xs text-amber-300 leading-relaxed">
              {dict.settingsModal.autoStandupNoActiveMeetings}
            </p>
          )}

          {isSelectedMeetingMissing && (
            <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{dict.settingsModal.autoStandupMeetingMissingWarning}</span>
            </div>
          )}
        </div>

        {/* Delivery Mode */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-300">
            {dict.settingsModal.autoStandupDeliveryModeLabel}
          </span>
          <SegmentedControl
            ariaLabel={dict.settingsModal.autoStandupDeliveryModeLabel}
            size="sm"
            fullWidth
            value={config.shareImmediately ? 'share' : 'draft'}
            onChange={(mode) =>
              setConfig((prev) => ({ ...prev, shareImmediately: mode === 'share' }))
            }
            options={[
              { value: 'draft', label: dict.settingsModal.autoStandupModeDraft },
              { value: 'share', label: dict.settingsModal.autoStandupModeShare },
            ]}
            disabled={isBusy}
          />
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={isBusy || !config.parabolMeetingId}
            onClick={() => void handleRunNow()}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium text-slate-100 bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.15] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {isRunningNow ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            )}
            <span>
              {isRunningNow
                ? dict.settingsModal.autoStandupRunningBtn
                : dict.settingsModal.autoStandupRunNowBtn}
            </span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-sky-500 hover:bg-sky-400 transition-colors cursor-pointer disabled:opacity-50"
          >
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {isSaving
                ? dict.settingsModal.autoStandupSavingBtn
                : dict.settingsModal.autoStandupSaveBtn}
            </span>
          </button>
        </div>

        {/* Recent Runs */}
        <div className="pt-3 border-t border-slate-700/70 space-y-2">
          <span className="block text-xs font-medium text-slate-300">
            {dict.settingsModal.autoStandupHistoryTitle}
          </span>

          {runs.length === 0 ? (
            <div className="p-3 rounded-xl bg-[#253349]/45 border border-slate-600/60 text-xs text-slate-400 flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span>{dict.settingsModal.autoStandupHistoryEmpty}</span>
            </div>
          ) : (
            <div className="space-y-2">
              {runs.slice(0, 5).map((run) => (
                <div
                  key={run.id}
                  className="p-3 rounded-xl bg-[#253349]/55 border border-slate-600/75 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-mono font-medium text-slate-200 tabular-nums">
                        {run.runDate}
                      </span>
                      {renderRunStatusBadge(run.status, {
                        success: dict.settingsModal.autoStandupStatusSuccess,
                        skipped: dict.settingsModal.autoStandupStatusSkipped,
                        failed: dict.settingsModal.autoStandupStatusFailed,
                        running: dict.settingsModal.autoStandupStatusRunning,
                      })}
                      {run.status === 'SUCCESS' && (
                        <span className="text-xs text-slate-400 tabular-nums">
                          {run.commitCount}c / {run.prCount}PR •{' '}
                          {run.parabolShared
                            ? dict.settingsModal.autoStandupSharedBadge
                            : dict.settingsModal.autoStandupDraftBadge}
                        </span>
                      )}
                    </div>

                    {run.parabolMeetingUrl && (
                      <a
                        href={run.parabolMeetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 shrink-0"
                      >
                        <span>{dict.settingsModal.autoStandupViewMeetingBtn}</span>
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>

                  {run.errorMessage && (
                    <p className="text-xs text-rose-300 leading-relaxed">{run.errorMessage}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
