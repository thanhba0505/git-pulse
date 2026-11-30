'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AiConnectionSummary,
  AutoStandupConfig,
  CronSyncStatus,
  GitAccountSummary,
  GitHubWorkspacesResponse,
  ParabolConnectionSummary,
} from '../../types';
import { useTranslation } from '../../i18n';
import { api } from '../../lib/api';
import { ConfirmModal } from '../ui/ConfirmModal';
import { useToast } from '../ui/Toast';
import { AutoStandupJobModal } from './AutoStandupJobModal';
import {
  AlertCircle,
  Building2,
  Clock,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';

interface AutoStandupSectionProps {
  isOpen: boolean;
  isActiveTab: boolean;
  accounts: readonly GitAccountSummary[];
  aiConnections: readonly AiConnectionSummary[];
  workspaces: GitHubWorkspacesResponse | null;
  parabolConnections: readonly ParabolConnectionSummary[];
  onRefreshAiModels: (connectionId: string) => Promise<void>;
  onError: (message: string | null) => void;
}

export function AutoStandupSection({
  isOpen,
  isActiveTab,
  accounts,
  aiConnections,
  workspaces,
  parabolConnections,
  onRefreshAiModels,
  onError,
}: AutoStandupSectionProps) {
  const { dict, t, locale } = useTranslation();
  const { showToast } = useToast();

  const [jobs, setJobs] = useState<AutoStandupConfig[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<AutoStandupConfig | null>(null);

  const [isLoadingState, setIsLoadingState] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [togglingJobId, setTogglingJobId] = useState<string | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AutoStandupConfig | null>(null);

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
    setDeleteTarget(null);
    setEditingJob(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (job: AutoStandupConfig) => {
    onError(null);
    setDeleteTarget(null);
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

  const handleToggleJobStatus = async (job: AutoStandupConfig) => {
    setTogglingJobId(job.id);
    onError(null);
    try {
      const nextState = await api.autoStandup.updateJob(job.id, {
        name: job.name,
        enabled: !job.enabled,
        timezone: job.timezone,
        runTime: job.runTime,
        weekdays: job.weekdays,
        reportPlatform: job.reportPlatform,
        parabolConnectionId: job.parabolConnectionId,
        parabolMeetingId: job.parabolMeetingId,
        parabolMeetingName: job.parabolMeetingName,
        parabolPromptId: job.parabolPromptId,
        shareImmediately: job.shareImmediately,
        includePersonal: job.includePersonal,
        includedOrgs: job.includedOrgs,
        aiEngine: job.aiEngine,
        aiConnectionId: job.aiConnectionId,
        aiModel: job.aiModel,
        aiFallbackModels: job.aiFallbackModels,
      });
      setJobs(nextState.jobs);
      showToast({ title: dict.settingsModal.autoStandupSavedToast, variant: 'success' });
      if (nextState.cronSync && !nextState.cronSync.synced) {
        showToast({
          title: nextState.cronSync.error || dict.settingsModal.autoStandupCronSyncErrorToast,
          variant: 'error',
        });
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : dict.settingsModal.autoStandupSaveError);
    } finally {
      setTogglingJobId(null);
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    setDeletingJobId(jobId);
    onError(null);
    try {
      const nextState = await api.autoStandup.deleteJob(jobId);
      setJobs(nextState.jobs);
      setDeleteTarget(null);
      if (editingJob?.id === jobId) {
        setIsModalOpen(false);
        setEditingJob(null);
      }
      showToast({ title: dict.settingsModal.autoStandupDeletedToast, variant: 'success' });
    } catch (err) {
      onError(err instanceof Error ? err.message : dict.settingsModal.autoStandupDeleteError);
      setDeleteTarget(null);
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

  const isBusy = runningJobId !== null || deletingJobId !== null || togglingJobId !== null;

  const formatWeekdaysSummary = (days: readonly number[]) => {
    const labels = dict.settingsModal.autoStandupWeekdayLabels;
    return days
      .slice()
      .sort((a, b) => a - b)
      .map((d) => labels[d - 1])
      .filter(Boolean)
      .join(', ');
  };

  const formatPlatformTag = (platform: AutoStandupConfig['reportPlatform']) => {
    return platform === 'PARABOL' ? 'Parabol' : platform;
  };

  const formatAiSummary = (job: AutoStandupConfig) => {
    if (!job.aiEngine) return dict.settingsModal.autoStandupAiAutoOption;
    const providerLabel =
      job.aiEngine === 'GITHUB_MODELS'
        ? dict.aiConsole.githubModelsLabel
        : job.aiEngine === 'GROQ'
          ? dict.aiConsole.groqProviderLabel
          : dict.aiConsole.geminiProviderLabel;
    return job.aiModel ? `${providerLabel} • ${job.aiModel}` : providerLabel;
  };

  const formatScopeSummary = (job: AutoStandupConfig) => {
    const parts: string[] = [];
    if (job.includePersonal) {
      parts.push(dict.settingsModal.autoStandupPersonalScopeLabel);
    }
    if (job.includedOrgs.length > 0) {
      parts.push(...job.includedOrgs);
    } else {
      parts.push(dict.settingsModal.autoStandupOrgsAllBadge);
    }
    return parts.join(', ');
  };

  return (
    <section id="settings-auto-standup" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-xs font-mono uppercase tracking-wider text-slate-400">
            {dict.settingsModal.autoStandupSection}
          </h3>
          {isLoadingState && (
            <Loader2
              className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0"
              aria-hidden="true"
            />
          )}
        </div>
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

      {loadError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-rose-200"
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

      {/* Empty State */}
      {jobs.length === 0 && !isLoadingState && (
        <div className="rounded-xl border border-dashed border-slate-600/80 bg-[#1B273B]/60 p-6 text-center space-y-2.5">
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

      {/* Flat Jobs List */}
      {jobs.length > 0 && (
        <div className="space-y-3">
          {jobs.map((job) => {
            const isRunningThis = runningJobId === job.id;
            const isTogglingThis = togglingJobId === job.id;

            return (
              <div
                key={job.id}
                className="rounded-xl border p-4 space-y-3 bg-[#1B273B]/75 border-slate-600/75"
              >
                {/* Header: Name + Platform Tag + Per-Job Status Switch */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {job.name}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-indigo-500/15 text-indigo-300 border border-indigo-400/30">
                        {formatPlatformTag(job.reportPlatform)}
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
                      <span className="text-slate-400">{formatWeekdaysSummary(job.weekdays)}</span>
                    </div>
                  </div>

                  {/* Status Switch inside each job */}
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-xs font-medium ${
                        job.enabled ? 'text-emerald-300' : 'text-slate-400'
                      }`}
                    >
                      {job.enabled
                        ? dict.settingsModal.autoStandupActiveBadge
                        : dict.settingsModal.autoStandupPausedBadge}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={job.enabled}
                      aria-label={`${dict.settingsModal.autoStandupStatusLabel}: ${job.name}`}
                      disabled={isBusy}
                      onClick={() => void handleToggleJobStatus(job)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                        job.enabled
                          ? 'bg-sky-500 border-sky-400'
                          : 'bg-slate-700 border-slate-500 hover:border-slate-400'
                      }`}
                    >
                      {isTogglingThis ? (
                        <Loader2
                          className="w-3.5 h-3.5 animate-spin text-white mx-auto"
                          aria-hidden="true"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                            job.enabled ? 'translate-x-5' : 'translate-x-1'
                          }`}
                        />
                      )}
                    </button>
                  </div>
                </div>

                {/* Metadata: Meeting, AI Model + Fallback, GitHub Scope */}
                <div className="space-y-1.5 text-xs text-slate-400">
                  {job.parabolMeetingName && (
                    <div className="truncate">
                      {formatPlatformTag(job.reportPlatform)}:{' '}
                      <span className="text-slate-200">{job.parabolMeetingName}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-slate-300 min-w-0">
                      <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                      <span className="truncate font-mono">{formatAiSummary(job)}</span>
                    </span>
                    {job.aiFallbackModels.length > 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-sky-500/10 text-sky-300 border border-sky-400/25 shrink-0">
                        {t('settingsModal.autoStandupFallbackCountBadge', {
                          count: job.aiFallbackModels.length,
                        })}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 min-w-0">
                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="truncate">{formatScopeSummary(job)}</span>
                  </div>
                </div>

                {/* Footer: Last Run Telemetry + Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-700/70 text-xs">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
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

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setDeleteTarget(job)}
                      aria-label={dict.settingsModal.autoStandupDeleteJobBtn}
                      className="inline-flex items-center justify-center min-w-[30px] min-h-[30px] rounded-lg text-xs text-rose-300 hover:text-rose-200 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 transition-colors cursor-pointer disabled:opacity-45"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AutoStandupJobModal
        isOpen={isModalOpen}
        editingJob={editingJob}
        accounts={accounts}
        aiConnections={aiConnections}
        workspaces={workspaces}
        parabolConnections={parabolConnections}
        onRefreshAiModels={onRefreshAiModels}
        onClose={handleCloseModal}
        onSaved={handleSaved}
      />

      <ConfirmModal
        isOpen={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => (deleteTarget ? handleDeleteJob(deleteTarget.id) : undefined)}
        title={dict.settingsModal.autoStandupConfirmDeleteTitle}
        description={dict.settingsModal.autoStandupConfirmDeleteDesc}
        itemLabel={
          deleteTarget
            ? `${deleteTarget.name} (${deleteTarget.runTime} • ${deleteTarget.timezone})`
            : null
        }
        confirmLabel={dict.settingsModal.autoStandupConfirmDeleteBtn}
        isLoading={deletingJobId !== null}
      />
    </section>
  );
}
