'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AutoStandupConfig,
  CronSyncStatus,
  ParabolConnectionSummary,
  ParabolStandupMeeting,
  ReportPlatformType,
  UpdateAutoStandupConfigInput,
} from '../../types';
import { useTranslation } from '../../i18n';
import { api } from '../../lib/api';
import { Input } from '../ui/Input';
import { ModalDialog } from '../ui/ModalDialog';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Select, SelectOption } from '../ui/Select';
import { ToggleSwitchRow } from '../ui/ToggleSwitchRow';
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  Loader2,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';

interface JobDraft {
  name: string;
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
}

interface AutoStandupJobModalProps {
  isOpen: boolean;
  editingJob: AutoStandupConfig | null;
  parabolConnections: readonly ParabolConnectionSummary[];
  onClose: () => void;
  onSaved: (jobs: AutoStandupConfig[], cronSync?: CronSyncStatus) => void;
}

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

function buildInitialDraft(
  editingJob: AutoStandupConfig | null,
  defaultConnectionId: string | null,
): JobDraft {
  if (editingJob) {
    return {
      name: editingJob.name,
      enabled: editingJob.enabled,
      timezone: editingJob.timezone,
      runTime: editingJob.runTime,
      weekdays: [...editingJob.weekdays],
      reportPlatform: editingJob.reportPlatform,
      parabolConnectionId: editingJob.parabolConnectionId,
      parabolMeetingId: editingJob.parabolMeetingId,
      parabolMeetingName: editingJob.parabolMeetingName,
      parabolPromptId: editingJob.parabolPromptId,
      shareImmediately: editingJob.shareImmediately,
    };
  }

  return {
    name: '',
    enabled: true,
    timezone: 'Asia/Ho_Chi_Minh',
    runTime: '20:00',
    weekdays: [1, 2, 3, 4, 5],
    reportPlatform: 'PARABOL',
    parabolConnectionId: defaultConnectionId,
    parabolMeetingId: null,
    parabolMeetingName: null,
    parabolPromptId: null,
    shareImmediately: false,
  };
}

export function AutoStandupJobModal({
  isOpen,
  editingJob,
  parabolConnections,
  onClose,
  onSaved,
}: AutoStandupJobModalProps) {
  const { dict } = useTranslation();

  const fallbackParabolConn = useMemo(
    () =>
      parabolConnections.find((c) => c.isActive && c.status === 'ACTIVE') ??
      parabolConnections.find((c) => c.status === 'ACTIVE') ??
      parabolConnections[0] ??
      null,
    [parabolConnections],
  );

  const [draft, setDraft] = useState<JobDraft>(() =>
    buildInitialDraft(editingJob, fallbackParabolConn?.id ?? null),
  );
  const [meetings, setMeetings] = useState<ParabolStandupMeeting[]>([]);
  const [meetingsLoaded, setMeetingsLoaded] = useState(false);
  const [isLoadingMeetings, setIsLoadingMeetings] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMeetings = useCallback(
    async (connectionId: string, refresh = false) => {
      const conn = parabolConnections.find((c) => c.id === connectionId);
      if (!conn || conn.status !== 'ACTIVE') {
        setMeetings([]);
        setMeetingsLoaded(true);
        return;
      }
      setIsLoadingMeetings(true);
      try {
        const res = await api.parabol.listStandups({
          connectionId: conn.id,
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
    [parabolConnections],
  );

  useEffect(() => {
    if (!isOpen) return;
    const nextDraft = buildInitialDraft(editingJob, fallbackParabolConn?.id ?? null);
    setDraft(nextDraft);
    setError(null);
    setMeetingsLoaded(false);
    const connId = nextDraft.parabolConnectionId ?? fallbackParabolConn?.id ?? '';
    void loadMeetings(connId, false);
  }, [isOpen, editingJob, fallbackParabolConn, loadMeetings]);

  const effectiveConnectionId = draft.parabolConnectionId ?? fallbackParabolConn?.id ?? '';
  const selectedConnection = useMemo(
    () => parabolConnections.find((c) => c.id === effectiveConnectionId) ?? null,
    [parabolConnections, effectiveConnectionId],
  );
  const isSelectedAccountMissing = Boolean(draft.parabolConnectionId && !selectedConnection);
  const isAccountUsable = Boolean(selectedConnection && selectedConnection.status === 'ACTIVE');

  const timezoneOptions = useMemo<SelectOption<string>[]>(() => {
    const set = new Set<string>(COMMON_TIMEZONES);
    if (draft.timezone) set.add(draft.timezone);
    return Array.from(set).map((tz) => ({ value: tz, label: tz }));
  }, [draft.timezone]);

  const platformOptions = useMemo<SelectOption<ReportPlatformType>[]>(
    () => [
      {
        value: 'PARABOL',
        label: dict.settingsModal.platformParabolLabel,
        description: dict.settingsModal.platformParabolDesc,
      },
    ],
    [dict.settingsModal.platformParabolLabel, dict.settingsModal.platformParabolDesc],
  );

  const accountOptions = useMemo<SelectOption<string>[]>(() => {
    const opts: SelectOption<string>[] = parabolConnections.map((conn) => ({
      value: conn.id,
      label: conn.parabolName || conn.label,
      description: [conn.parabolEmail, conn.maskedPrefix].filter(Boolean).join(' • '),
      badge:
        conn.status !== 'ACTIVE'
          ? conn.status
          : conn.isActive
            ? dict.settingsModal.autoStandupActiveBadge
            : undefined,
      badgeTone: conn.status !== 'ACTIVE' ? 'amber' : conn.isActive ? 'emerald' : undefined,
    }));

    if (isSelectedAccountMissing && draft.parabolConnectionId) {
      opts.unshift({
        value: draft.parabolConnectionId,
        label: dict.settingsModal.autoStandupAccountPlaceholder,
        description: dict.settingsModal.autoStandupAccountMissingWarning,
        badge: 'MISSING',
        badgeTone: 'rose',
      });
    }

    return opts;
  }, [
    parabolConnections,
    isSelectedAccountMissing,
    draft.parabolConnectionId,
    dict.settingsModal.autoStandupActiveBadge,
    dict.settingsModal.autoStandupAccountPlaceholder,
    dict.settingsModal.autoStandupAccountMissingWarning,
  ]);

  const selectedMeeting = useMemo(
    () => meetings.find((m) => m.id === draft.parabolMeetingId) ?? null,
    [meetings, draft.parabolMeetingId],
  );

  const meetingPrompts = useMemo(() => selectedMeeting?.prompts ?? [], [selectedMeeting]);

  const effectivePromptId = useMemo(() => {
    if (!draft.parabolMeetingId) return '';
    if (draft.parabolPromptId && meetingPrompts.some((p) => p.id === draft.parabolPromptId)) {
      return draft.parabolPromptId;
    }
    return meetingPrompts[0]?.id ?? draft.parabolPromptId ?? '';
  }, [draft.parabolMeetingId, draft.parabolPromptId, meetingPrompts]);

  const isSelectedMeetingMissing = Boolean(
    draft.parabolMeetingId &&
    meetingsLoaded &&
    isAccountUsable &&
    !meetings.some((m) => m.id === draft.parabolMeetingId),
  );

  const isSelectedPromptMissing = Boolean(
    draft.parabolMeetingId &&
    draft.parabolPromptId &&
    meetingsLoaded &&
    isAccountUsable &&
    selectedMeeting &&
    meetingPrompts.length > 0 &&
    !meetingPrompts.some((p) => p.id === draft.parabolPromptId),
  );

  const meetingOptions = useMemo<SelectOption<string>[]>(() => {
    const opts: SelectOption<string>[] = meetings.map((m) => ({
      value: m.id,
      label: m.name,
      description: m.teamName || undefined,
    }));

    if (draft.parabolMeetingId && !meetings.some((m) => m.id === draft.parabolMeetingId)) {
      opts.unshift({
        value: draft.parabolMeetingId,
        label: draft.parabolMeetingName || draft.parabolMeetingId,
        badge: isSelectedMeetingMissing ? 'MISSING' : undefined,
        badgeTone: isSelectedMeetingMissing ? 'rose' : undefined,
      });
    }

    return opts;
  }, [meetings, draft.parabolMeetingId, draft.parabolMeetingName, isSelectedMeetingMissing]);

  const promptOptions = useMemo<SelectOption<string>[]>(() => {
    const opts: SelectOption<string>[] = meetingPrompts.map((p) => ({
      value: p.id,
      label: p.question,
    }));

    if (draft.parabolPromptId && !meetingPrompts.some((p) => p.id === draft.parabolPromptId)) {
      opts.unshift({
        value: draft.parabolPromptId,
        label: draft.parabolPromptId,
        badge: isSelectedPromptMissing ? 'MISSING' : undefined,
        badgeTone: isSelectedPromptMissing ? 'rose' : undefined,
      });
    }

    return opts;
  }, [meetingPrompts, draft.parabolPromptId, isSelectedPromptMissing]);

  const handleSelectAccount = (connectionId: string) => {
    setDraft((prev) => ({
      ...prev,
      parabolConnectionId: connectionId || null,
      parabolMeetingId: null,
      parabolMeetingName: null,
      parabolPromptId: null,
    }));
    setMeetingsLoaded(false);
    if (connectionId) {
      void loadMeetings(connectionId, false);
    }
  };

  const handleSelectMeeting = (meetingId: string) => {
    const found = meetings.find((m) => m.id === meetingId);
    setDraft((prev) => ({
      ...prev,
      parabolMeetingId: meetingId || null,
      parabolMeetingName: found?.name ?? null,
      parabolPromptId: found?.prompts[0]?.id ?? null,
      name: prev.name.trim() ? prev.name : (found?.name ?? ''),
    }));
  };

  const handleSelectPrompt = (promptId: string) => {
    setDraft((prev) => ({
      ...prev,
      parabolPromptId: promptId || null,
    }));
  };

  const toggleWeekday = (day: number) => {
    setDraft((prev) => {
      const exists = prev.weekdays.includes(day);
      if (exists && prev.weekdays.length <= 1) {
        return prev;
      }
      const next = exists
        ? prev.weekdays.filter((d) => d !== day)
        : [...prev.weekdays, day].sort((a, b) => a - b);
      return { ...prev, weekdays: next };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);
    try {
      const payload: UpdateAutoStandupConfigInput = {
        name: draft.name.trim() || undefined,
        enabled: draft.enabled,
        timezone: draft.timezone,
        runTime: draft.runTime,
        weekdays: draft.weekdays,
        reportPlatform: draft.reportPlatform,
        parabolConnectionId: effectiveConnectionId || null,
        parabolMeetingId: draft.parabolMeetingId,
        parabolMeetingName: draft.parabolMeetingName,
        parabolPromptId: effectivePromptId || draft.parabolPromptId,
        shareImmediately: draft.shareImmediately,
      };

      const nextState = editingJob
        ? await api.autoStandup.updateJob(editingJob.id, payload)
        : await api.autoStandup.createJob(payload);

      onSaved(nextState.jobs, nextState.cronSync);
    } catch (err) {
      setError(err instanceof Error ? err.message : dict.settingsModal.autoStandupSaveError);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="auto-standup-job-modal-title"
      maxWidthClass="max-w-xl"
      dismissible={!isSaving}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-6 py-5 border-b border-slate-700/80 shrink-0">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400 shrink-0"
            aria-hidden="true"
          >
            <CalendarClock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2
              id="auto-standup-job-modal-title"
              className="text-base font-semibold text-slate-100 tracking-tight"
            >
              {editingJob
                ? dict.settingsModal.autoStandupEditorEditTitle
                : dict.settingsModal.autoStandupEditorCreateTitle}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              {dict.settingsModal.autoStandupDesc}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={isSaving}
          onClick={onClose}
          aria-label={dict.common.close}
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-700/80 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 disabled:opacity-45"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Form Body + Footer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        className="flex flex-col flex-1 min-h-0"
      >
        <div className="p-6 space-y-5 overflow-y-auto gp-scroll-area flex-1 min-h-0">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{error}</span>
            </div>
          )}

          <Input
            id="auto-standup-job-name"
            label={dict.settingsModal.autoStandupJobNameLabel}
            placeholder={dict.settingsModal.autoStandupJobNamePlaceholder}
            value={draft.name}
            onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
            disabled={isSaving}
            maxLength={100}
          />

          <ToggleSwitchRow
            id="settings-auto-standup-enabled"
            label={dict.settingsModal.autoStandupStatusLabel}
            description={
              draft.enabled
                ? dict.settingsModal.autoStandupActiveBadge
                : dict.settingsModal.autoStandupPausedBadge
            }
            checked={draft.enabled}
            disabled={isSaving}
            onChange={(enabled) => setDraft((prev) => ({ ...prev, enabled }))}
            className="rounded-xl bg-[#253349]/60 border border-slate-600/70"
          />

          {/* Schedule & Timezone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              id="auto-standup-runtime"
              type="time"
              step={60}
              label={dict.settingsModal.autoStandupRunTimeLabel}
              value={draft.runTime}
              onChange={(e) => {
                const nextTime = e.target.value;
                if (nextTime) {
                  setDraft((prev) => ({ ...prev, runTime: nextTime }));
                }
              }}
              disabled={isSaving}
              className="font-mono tabular-nums [color-scheme:dark]"
            />
            <Select
              id="auto-standup-timezone"
              label={dict.settingsModal.autoStandupTimezoneLabel}
              value={draft.timezone}
              options={timezoneOptions}
              onChange={(timezone) => setDraft((prev) => ({ ...prev, timezone }))}
              disabled={isSaving}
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
                const selected = draft.weekdays.includes(dayNum);
                return (
                  <button
                    key={dayNum}
                    type="button"
                    aria-pressed={selected}
                    disabled={isSaving}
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

          {/* Reporting Platform & Connected Account */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              id="auto-standup-platform"
              label={dict.settingsModal.autoStandupPlatformLabel}
              value={draft.reportPlatform}
              options={platformOptions}
              onChange={(reportPlatform) => setDraft((prev) => ({ ...prev, reportPlatform }))}
              disabled={isSaving}
            />
            <Select
              id="auto-standup-account"
              label={dict.settingsModal.autoStandupAccountLabel}
              value={effectiveConnectionId}
              options={accountOptions}
              onChange={handleSelectAccount}
              disabled={isSaving || accountOptions.length === 0}
              placeholder={dict.settingsModal.autoStandupAccountPlaceholder}
            />
          </div>

          {parabolConnections.length === 0 && (
            <p className="text-xs text-amber-300 leading-relaxed">
              {dict.settingsModal.autoStandupNoAccountsWarning}
            </p>
          )}

          {isSelectedAccountMissing && (
            <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{dict.settingsModal.autoStandupAccountMissingWarning}</span>
            </div>
          )}

          {/* Target Parabol Meeting */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">
                {dict.settingsModal.autoStandupMeetingLabel}
              </span>
              <button
                type="button"
                disabled={!isAccountUsable || isLoadingMeetings || isSaving}
                onClick={() => void loadMeetings(effectiveConnectionId, true)}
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
              value={draft.parabolMeetingId ?? ''}
              options={meetingOptions}
              onChange={handleSelectMeeting}
              disabled={!isAccountUsable || isSaving}
              placeholder={dict.settingsModal.autoStandupMeetingPlaceholder}
            />

            {meetingsLoaded && isAccountUsable && meetings.length === 0 && (
              <p className="text-xs text-amber-300 leading-relaxed">
                {dict.settingsModal.autoStandupNoActiveMeetings}
              </p>
            )}

            {isSelectedMeetingMissing && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
                <AlertTriangle
                  className="w-4 h-4 text-rose-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{dict.settingsModal.autoStandupMeetingMissingWarning}</span>
              </div>
            )}
          </div>

          {/* Target Parabol Prompt */}
          {draft.parabolMeetingId && (
            <div className="space-y-2">
              <Select
                id="auto-standup-parabol-prompt"
                label={dict.settingsModal.autoStandupPromptLabel}
                value={effectivePromptId}
                options={promptOptions}
                onChange={handleSelectPrompt}
                disabled={
                  !isAccountUsable || isLoadingMeetings || promptOptions.length === 0 || isSaving
                }
                placeholder={dict.settingsModal.autoStandupPromptPlaceholder}
              />

              {meetingsLoaded &&
                isAccountUsable &&
                selectedMeeting &&
                meetingPrompts.length === 0 && (
                  <p className="text-xs text-amber-300 leading-relaxed">
                    {dict.settingsModal.autoStandupNoPrompts}
                  </p>
                )}

              {isSelectedPromptMissing && (
                <div className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 leading-relaxed">
                  <AlertTriangle
                    className="w-4 h-4 text-rose-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{dict.settingsModal.autoStandupPromptMissingWarning}</span>
                </div>
              )}
            </div>
          )}

          {/* Delivery Mode */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-300">
              {dict.settingsModal.autoStandupDeliveryModeLabel}
            </span>
            <SegmentedControl
              ariaLabel={dict.settingsModal.autoStandupDeliveryModeLabel}
              size="sm"
              fullWidth
              value={draft.shareImmediately ? 'share' : 'draft'}
              onChange={(mode) =>
                setDraft((prev) => ({ ...prev, shareImmediately: mode === 'share' }))
              }
              options={[
                { value: 'draft', label: dict.settingsModal.autoStandupModeDraft },
                { value: 'share', label: dict.settingsModal.autoStandupModeShare },
              ]}
              disabled={isSaving}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-700/80 bg-[#0F172A]/65 shrink-0">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.15] cursor-pointer disabled:opacity-50"
          >
            {dict.common.cancel}
          </button>

          <button
            type="submit"
            disabled={isSaving}
            className="gp-cta-shimmer inline-flex items-center gap-2 min-h-[36px] px-5 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-sky-500 hover:bg-sky-400 disabled:opacity-50 cursor-pointer"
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
      </form>
    </ModalDialog>
  );
}
