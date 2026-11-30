'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AutoStandupConfig, CronSyncStatus, ParabolConnectionSummary } from '../../types';
import { useTranslation } from '../../i18n';
import { api } from '../../lib/api';
import { useToast } from '../ui/Toast';
import { AutoStandupJobModal } from './AutoStandupJobModal';
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  Check,
  Clock,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';

interface AutoStandupSectionProps {
  isOpen: boolean;
  isActiveTab: boolean;
  hasActiveGithub: boolean;
  hasActiveAi: boolean;
  parabolConnections: readonly ParabolConnectionSummary[];
  onError: (message: string | null) => void;
}

export function AutoStandupSection({
  isOpen,
  isActiveTab,
  hasActiveGithub,
  hasActiveAi,
  parabolConnections,
  onError,
}: AutoStandupSectionProps) {
  const { dict, locale } = useTranslation();
  const { showToast } = useToast();

  const [jobs, setJobs] = useState<AutoStandupConfig[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<AutoStandupConfig | null>(null);

  const [isLoadingState, setIsLoadingState] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadWorkspaceState = useCallback(async () => {
    setIsLoadingState(true);
    setLoadError(null);
    try {
      const state = await api.autoStandup.getState();
      setJobs(state.jobs);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : dict.settingsModal.autoStandupLoadError);
    } finally {
      setIsLoadingState(false);
    }
  }, [dict.settingsModal.autoStandupLoadError]);

  useEffect(() => {
    if (!isOpen || !isActiveTab) return;
    void loadWorkspaceState();
  }, [isOpen, isActiveTab, loadWorkspaceState]);

  const handleOpenCreate = () => {
    onError(null);
    setConfirmDeleteId(null);
    setEditingJob(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (job: AutoStandupConfig) => {
    onError(null);
    setConfirmDeleteId(null);
    setEditingJob(job);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingJob(null);
  };

  const handleSaved = (nextJobs: AutoStandupConfig[], cronSync?: CronSyncStatus) => {
    setJobs(nextJobs);
    setIsModalOpen(false);
    setEditingJob(null);
    showToast({ title: dict.settingsModal.autoStandupSavedToast, variant: 'success' });

    if (cronSync && !cronSync.synced) {
      showToast({
        title: cronSync.error || dict.settingsModal.autoStandupCronSyncErrorToast,
        variant: 'error',
      });
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    setDeletingJobId(jobId);
    onError(null);
    try {
      const nextState = await api.autoStandup.deleteJob(jobId);
      setJobs(nextState.jobs);
      setConfirmDeleteId(null);
      if (editingJob?.id === jobId) {
        setIsModalOpen(false);
        setEditingJob(null);
      }
      showToast({ title: dict.settingsModal.autoStandupDeletedToast, variant: 'success' });
    } catch (err) {
      onError(err instanceof Error ? err.message : dict.settingsModal.autoStandupDeleteError);
    } finally {
      setDeletingJobId(null);
    }
  };

  const handleRunNow = async (jobId: string) => {
    setRunningJobId(jobId);
    onError(null);
    try {
      const { run } = await api.autoStandup.runNow(jobId);
      await loadWorkspaceState();

      if (run.status === 'SUCCESS') {
        showToast({ title: dict.settingsModal.autoStandupRunSuccessToast, variant: 'success' });
      } else if (run.status === 'SKIPPED_NO_ACTIVITY') {
        showToast({ title: dict.settingsModal.autoStandupRunSkippedToast, variant: 'info' });
      } else {
        showToast({
          title: run.errorMessage || dict.settingsModal.autoStandupRunFailedToast,
          variant: 'error',
        });
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : dict.settingsModal.autoStandupRunError);
    } finally {
      setRunningJobId(null);
    }
  };

  const readinessItems = [
    { label: dict.settingsModal.autoStandupReadinessGithub, ok: hasActiveGithub },
    { label: dict.settingsModal.autoStandupReadinessAi, ok: hasActiveAi },
    {
      label: dict.settingsModal.autoStandupReadinessParabol,
      ok: parabolConnections.some((c) => c.status === 'ACTIVE'),
    },
  ];

  const isBusy = runningJobId !== null || deletingJobId !== null;

  const formatWeekdaysSummary = (days: readonly number[]) => {
    const labels = dict.settingsModal.autoStandupWeekdayLabels;
    return days
      .slice()
      .sort((a, b) => a - b)
      .map((d) => labels[d - 1])
      .filter(Boolean)
      .join(', ');
  };

  return (
    <section id="settings-auto-standup" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400">
          {dict.settingsModal.autoStandupSection}
        </h3>
        <button
          type="button"
          disabled={isBusy}
          onClick={handleOpenCreate}
          className="inline-flex items-center gap-1.5 min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-950 bg-sky-500 hover:bg-sky-400 transition-colors cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{dict.settingsModal.autoStandupAddJobBtn}</span>
        </button>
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

        {loadError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-rose-200"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="break-words">{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadWorkspaceState()}
              disabled={isLoadingState}
              className="inline-flex items-center gap-1.5 min-h-[30px] px-2.5 py-1 rounded-md text-xs font-medium text-slate-100 bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.16] transition-colors cursor-pointer shrink-0 self-start sm:self-center"
            >
              <RefreshCw
                className={`w-3 h-3 ${isLoadingState ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{dict.historyModal.retryBtn}</span>
            </button>
          </div>
        )}

        {/* Global Readiness Matrix */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {readinessItems.map((item) => (
            <div
              key={item.label}
              className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium border ${
                item.ok
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/25'
              }`}
            >
              {item.ok ? (
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{item.label}</span>
            </div>
          ))}
        </div>

        {/* Created Jobs List */}
        {jobs.length === 0 && !isLoadingState && (
          <div className="rounded-xl border border-dashed border-slate-600/80 bg-[#152033]/55 p-5 text-center space-y-2.5">
            <div className="text-sm font-medium text-slate-200">
              {dict.settingsModal.autoStandupEmptyTitle}
            </div>
            <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              {dict.settingsModal.autoStandupEmptyDesc}
            </p>
            <button
              type="button"
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-950 bg-sky-500 hover:bg-sky-400 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{dict.settingsModal.autoStandupAddJobBtn}</span>
            </button>
          </div>
        )}

        {jobs.length > 0 && (
          <div className="space-y-2.5">
            {jobs.map((job) => {
              const isRunningThis = runningJobId === job.id;
              const isDeletingThis = deletingJobId === job.id;
              const isConfirmingDelete = confirmDeleteId === job.id;

              return (
                <div
                  key={job.id}
                  className="rounded-xl border p-3.5 space-y-2.5 bg-[#152033]/75 border-slate-600/75"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-100 truncate">
                          {job.name}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${
                            job.enabled
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-slate-600/25 text-slate-300 border-slate-500/35'
                          }`}
                        >
                          {job.enabled
                            ? dict.settingsModal.autoStandupActiveBadge
                            : dict.settingsModal.autoStandupPausedBadge}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-slate-700/60 text-slate-200 border border-slate-600/80">
                          {job.shareImmediately
                            ? dict.historyModal.sharedBadge
                            : dict.historyModal.draftBadge}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                        <span className="font-mono tabular-nums text-sky-300 font-semibold">
                          {job.runTime}
                        </span>
                        <span className="text-slate-400">{job.timezone}</span>
                        <span className="text-slate-400">
                          {formatWeekdaysSummary(job.weekdays)}
                        </span>
                      </div>

                      {job.parabolMeetingName && (
                        <div className="text-xs text-slate-400 truncate">
                          Parabol: <span className="text-slate-200">{job.parabolMeetingName}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy || !job.parabolMeetingId}
                        onClick={() => void handleRunNow(job.id)}
                        title={dict.settingsModal.autoStandupRunNowBtn}
                        className="inline-flex items-center gap-1 min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-medium text-slate-100 bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.15] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {isRunningThis ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Play className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                        )}
                        <span>{dict.settingsModal.autoStandupRunNowBtn}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleOpenEdit(job)}
                        aria-label={dict.settingsModal.autoStandupEditJobBtn}
                        className="inline-flex items-center gap-1 min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.14] transition-colors cursor-pointer disabled:opacity-45"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{dict.settingsModal.autoStandupEditJobBtn}</span>
                      </button>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteJob(job.id)}
                            className="inline-flex items-center gap-1 min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-semibold text-rose-100 bg-rose-500/80 hover:bg-rose-500 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {isDeletingThis && (
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                            )}
                            <span>{dict.settingsModal.autoStandupConfirmDeleteBtn}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(null)}
                            aria-label={dict.common.cancel}
                            className="inline-flex items-center justify-center min-w-[30px] min-h-[30px] rounded-lg text-xs text-slate-300 bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.14] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(job.id)}
                          aria-label={dict.settingsModal.autoStandupDeleteJobBtn}
                          className="inline-flex items-center justify-center min-w-[30px] min-h-[30px] rounded-lg text-xs text-rose-300 hover:text-rose-200 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition-colors cursor-pointer disabled:opacity-45"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Per-Job Last Run Telemetry */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-700/70 text-xs">
                    <div className="flex items-center gap-1.5 text-slate-400 min-w-0">
                      <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                      <span>{dict.settingsModal.autoStandupLastRunLabel}:</span>
                      <span className="font-mono text-slate-200 tabular-nums truncate">
                        {job.lastRunAt
                          ? new Date(job.lastRunAt).toLocaleString(
                              locale === 'en' ? 'en-US' : 'vi-VN',
                            )
                          : dict.settingsModal.autoStandupNeverRan}
                      </span>
                    </div>
                    {job.lastStatus && (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border shrink-0 ${
                          job.lastStatus === 'SUCCESS'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : job.lastStatus === 'SKIPPED_NO_ACTIVITY'
                              ? 'bg-slate-600/25 text-slate-300 border-slate-500/35'
                              : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                        }`}
                      >
                        {job.lastStatus === 'SUCCESS'
                          ? dict.settingsModal.autoStandupStatusSuccess
                          : job.lastStatus === 'SKIPPED_NO_ACTIVITY'
                            ? dict.settingsModal.autoStandupStatusSkipped
                            : dict.settingsModal.autoStandupStatusFailed}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AutoStandupJobModal
        isOpen={isModalOpen}
        editingJob={editingJob}
        parabolConnections={parabolConnections}
        onClose={handleCloseModal}
        onSaved={handleSaved}
      />
    </section>
  );
}
