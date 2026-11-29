'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  HistoryTabKey,
  PaginatedResponse,
  ReportItem,
  ReportSubmissionItem,
  ReportSubmissionSource,
  ReportSubmissionStatus,
} from '../../types';
import { api } from '../../lib/api';
import { useTranslation } from '../../i18n';
import { ModalDialog } from '../ui/ModalDialog';
import { HistoryListSkeleton } from '../ui/Skeleton';
import { useToast } from '../ui/Toast';
import {
  AlertCircle,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  History,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';

interface ReportHistoryModalProps {
  isOpen: boolean;
  initialTab?: HistoryTabKey;
  onClose: () => void;
}

const PAGE_SIZE = 8;

const EMPTY_SUMMARIES: PaginatedResponse<ReportItem> = {
  items: [],
  total: 0,
  page: 1,
  pageSize: PAGE_SIZE,
  totalPages: 1,
};

const EMPTY_SUBMISSIONS: PaginatedResponse<ReportSubmissionItem> = {
  items: [],
  total: 0,
  page: 1,
  pageSize: PAGE_SIZE,
  totalPages: 1,
};

function renderSubmissionStatusBadge(
  status: ReportSubmissionStatus,
  labels: { success: string; skipped: string; failed: string },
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
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30 shrink-0">
      <XCircle className="w-3 h-3" aria-hidden="true" />
      {labels.failed}
    </span>
  );
}

function getSourceBadgeMeta(
  source: ReportSubmissionSource,
  labels: {
    manual: string;
    mcp: string;
    autoCron: string;
    autoManual: string;
  },
): { label: string; Icon: typeof Send } {
  switch (source) {
    case 'MCP':
      return { label: labels.mcp, Icon: Terminal };
    case 'AUTO_CRON':
      return { label: labels.autoCron, Icon: Clock };
    case 'AUTO_MANUAL':
      return { label: labels.autoManual, Icon: Play };
    default:
      return { label: labels.manual, Icon: Send };
  }
}

export function ReportHistoryModal({
  isOpen,
  initialTab = 'summaries',
  onClose,
}: ReportHistoryModalProps) {
  const { locale, dict, t } = useTranslation();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<HistoryTabKey>(initialTab);
  const [summaryPage, setSummaryPage] = useState(1);
  const [submissionPage, setSubmissionPage] = useState(1);

  const [summaries, setSummaries] = useState<PaginatedResponse<ReportItem>>(EMPTY_SUMMARIES);
  const [submissions, setSubmissions] =
    useState<PaginatedResponse<ReportSubmissionItem>>(EMPTY_SUBMISSIONS);

  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const tabButtonRefs = useRef<Map<HistoryTabKey, HTMLButtonElement>>(new Map());
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setSummaryPage(1);
    setSubmissionPage(1);
    setConfirmDeleteId(null);
    setLoadError(null);
  }, [isOpen, initialTab]);

  const loadActiveTabPage = useCallback(
    async (tab: HistoryTabKey, page: number) => {
      setIsLoading(true);
      setLoadError(null);
      setConfirmDeleteId(null);
      try {
        if (tab === 'summaries') {
          const res = await api.reports.listSummaries(page, PAGE_SIZE);
          setSummaries(res);
        } else {
          const res = await api.reports.listSubmissions(page, PAGE_SIZE);
          setSubmissions(res);
        }
      } catch (err) {
        setLoadError((err as Error).message || dict.historyModal.loadError);
        if (tab === 'summaries') setSummaries(EMPTY_SUMMARIES);
        else setSubmissions(EMPTY_SUBMISSIONS);
      } finally {
        setIsLoading(false);
      }
    },
    [dict.historyModal.loadError],
  );

  const currentPage = activeTab === 'summaries' ? summaryPage : submissionPage;

  useEffect(() => {
    if (!isOpen) return;
    void loadActiveTabPage(activeTab, currentPage);
  }, [isOpen, activeTab, currentPage, loadActiveTabPage]);

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    showToast({
      title: dict.standupDock.copiedToast,
      variant: 'success',
    });
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedId(null), 2000);
  };

  const handleConfirmDeleteSummary = async (id: string) => {
    try {
      await api.reports.delete(id);
      showToast({ title: dict.toasts.reportDeleted, variant: 'info' });
      const nextPage =
        summaries.items.length === 1 && summaryPage > 1 ? summaryPage - 1 : summaryPage;
      if (nextPage !== summaryPage) {
        setSummaryPage(nextPage);
      } else {
        await loadActiveTabPage('summaries', summaryPage);
      }
    } catch (err) {
      showToast({ title: (err as Error).message || dict.historyModal.loadError, variant: 'error' });
    } finally {
      setConfirmDeleteId(null);
    }
  };

  const handleConfirmDeleteSubmission = async (id: string) => {
    try {
      await api.reports.deleteSubmission(id);
      showToast({ title: dict.historyModal.submissionDeletedToast, variant: 'info' });
      const nextPage =
        submissions.items.length === 1 && submissionPage > 1 ? submissionPage - 1 : submissionPage;
      if (nextPage !== submissionPage) {
        setSubmissionPage(nextPage);
      } else {
        await loadActiveTabPage('submissions', submissionPage);
      }
    } catch (err) {
      showToast({ title: (err as Error).message || dict.historyModal.loadError, variant: 'error' });
    } finally {
      setConfirmDeleteId(null);
    }
  };

  const tabItems: Array<{ key: HistoryTabKey; label: string; Icon: typeof Sparkles }> = [
    { key: 'summaries', label: dict.historyModal.tabSummaries, Icon: Sparkles },
    { key: 'submissions', label: dict.historyModal.tabSubmissions, Icon: Send },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabItems.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabItems.length) % tabItems.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabItems.length - 1;

    if (nextIdx === null) return;
    e.preventDefault();
    const target = tabItems[nextIdx];
    if (target) {
      setActiveTab(target.key);
      tabButtonRefs.current.get(target.key)?.focus();
    }
  };

  const dateLocale = locale === 'en' ? 'en-US' : 'vi-VN';
  const activeMeta = activeTab === 'summaries' ? summaries : submissions;

  const setActivePage = (page: number) => {
    if (activeTab === 'summaries') setSummaryPage(page);
    else setSubmissionPage(page);
  };

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="history-modal-title"
      maxWidthClass="max-w-4xl"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4 border-b border-slate-700/80 shrink-0">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400 shrink-0"
            aria-hidden="true"
          >
            <History className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2
              id="history-modal-title"
              className="text-base font-semibold text-slate-100 tracking-tight"
            >
              {dict.historyModal.title}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              {dict.historyModal.subtitle}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={dict.common.close}
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-700/80 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* WAI-ARIA Accessible 2-Tab Bar */}
      <div
        role="tablist"
        aria-label={dict.historyModal.tablistAria}
        className="flex items-center gap-1 px-6 border-b border-slate-700/80 shrink-0"
      >
        {tabItems.map((tab, idx) => {
          const isSelected = activeTab === tab.key;
          const Icon = tab.Icon;
          return (
            <button
              key={tab.key}
              id={`history-tab-${tab.key}`}
              ref={(el) => {
                if (el) tabButtonRefs.current.set(tab.key, el);
                else tabButtonRefs.current.delete(tab.key);
              }}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => setActiveTab(tab.key)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`relative shrink-0 inline-flex items-center gap-2 px-3.5 py-3 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 ${
                isSelected ? 'text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-1 bottom-0 border-b-2 border-sky-400"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Scrollable Content List */}
      <div
        role="tabpanel"
        aria-labelledby={`history-tab-${activeTab}`}
        className="flex-1 max-h-[62dvh] overflow-y-auto gp-scroll-area p-6 space-y-3"
      >
        {isLoading ? (
          <HistoryListSkeleton count={4} />
        ) : loadError ? (
          <div
            role="alert"
            className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-200"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed break-words">{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadActiveTabPage(activeTab, currentPage)}
              className="inline-flex items-center gap-1.5 min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium text-slate-100 bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.16] transition-colors cursor-pointer shrink-0 self-start sm:self-center"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{dict.historyModal.retryBtn}</span>
            </button>
          </div>
        ) : activeTab === 'summaries' ? (
          summaries.items.length === 0 ? (
            <p className="text-center text-xs text-slate-400 py-12">{dict.historyModal.empty}</p>
          ) : (
            <ul role="list" className="space-y-3">
              {summaries.items.map((report, index) => {
                const isConfirming = confirmDeleteId === report.id;

                return (
                  <li
                    key={report.id}
                    style={{ '--stagger-idx': index } as React.CSSProperties}
                    className="p-4 rounded-xl bg-[#253349]/75 border border-slate-600/80 hover:border-slate-500 transition-colors space-y-3 gp-stagger-item"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center flex-wrap gap-2 font-mono text-slate-400 min-w-0">
                        <Calendar
                          className="w-3.5 h-3.5 text-sky-400 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="tabular-nums text-slate-300">
                          {new Date(report.createdAt).toLocaleString(dateLocale)}
                        </span>
                        <span className="text-slate-400/70" aria-hidden="true">
                          •
                        </span>
                        <span className="text-slate-100 font-medium truncate max-w-[220px]">
                          {report.modelName}
                        </span>
                        <span className="text-slate-400/70" aria-hidden="true">
                          •
                        </span>
                        <span className="text-emerald-400 tabular-nums">
                          {t('historyModal.prsCount', { count: report.prCount })}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopy(report.id, report.summaryText)}
                          title={dict.historyModal.copyTooltip}
                          aria-label={dict.historyModal.copyTooltip}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-300 hover:text-white hover:bg-slate-700/80 transition-colors cursor-pointer"
                        >
                          {copiedId === report.id ? (
                            <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                          ) : (
                            <Copy className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>

                        {!isConfirming ? (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(report.id)}
                            title={dict.historyModal.deleteTooltip}
                            aria-label={dict.historyModal.deleteTooltip}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleConfirmDeleteSummary(report.id)}
                              className="px-2.5 py-1 rounded-md text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors cursor-pointer"
                            >
                              {dict.historyModal.confirmDeleteBtn}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1 rounded-md text-xs font-medium text-slate-200 bg-slate-700 hover:bg-slate-600 border border-slate-600 transition-colors cursor-pointer"
                            >
                              {dict.common.cancel}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg bg-[#152033] border border-slate-700/80 text-xs font-mono text-slate-100 whitespace-pre-wrap leading-relaxed break-words">
                      {report.summaryText}
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : submissions.items.length === 0 ? (
          <p className="text-center text-xs text-slate-400 py-12">
            {dict.historyModal.submissionsEmpty}
          </p>
        ) : (
          <ul role="list" className="space-y-3">
            {submissions.items.map((item, index) => {
              const isConfirming = confirmDeleteId === item.id;
              const sourceMeta = getSourceBadgeMeta(item.source, {
                manual: dict.historyModal.sourceManual,
                mcp: dict.historyModal.sourceMcp,
                autoCron: dict.historyModal.sourceAutoCron,
                autoManual: dict.historyModal.sourceAutoManual,
              });
              const SourceIcon = sourceMeta.Icon;

              return (
                <li
                  key={item.id}
                  style={{ '--stagger-idx': index } as React.CSSProperties}
                  className="p-4 rounded-xl bg-[#253349]/75 border border-slate-600/80 hover:border-slate-500 transition-colors space-y-3 gp-stagger-item"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center flex-wrap gap-2 min-w-0">
                      <Calendar className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                      <span className="font-mono tabular-nums text-slate-300">
                        {new Date(item.createdAt).toLocaleString(dateLocale)}
                      </span>
                      {renderSubmissionStatusBadge(item.status, {
                        success: dict.historyModal.statusSuccess,
                        skipped: dict.historyModal.statusSkipped,
                        failed: dict.historyModal.statusFailed,
                      })}
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium bg-sky-500/15 text-sky-300 border border-sky-400/25 shrink-0">
                        <SourceIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{sourceMeta.label}</span>
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-white/[0.06] text-slate-200 border border-white/[0.12] shrink-0">
                        {item.platform}
                        {item.accountLabel ? ` • ${item.accountLabel}` : ''}
                      </span>
                      {item.status === 'SUCCESS' && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-slate-700/70 text-slate-200 border border-slate-500/40 shrink-0">
                          {item.shared
                            ? dict.historyModal.sharedBadge
                            : dict.historyModal.draftBadge}
                        </span>
                      )}
                      {item.commitCount !== null && item.prCount !== null && (
                        <span className="font-mono text-slate-400 tabular-nums">
                          {t('historyModal.prsCount', { count: item.prCount })} •{' '}
                          {t('historyModal.commitsCount', { count: item.commitCount })}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.meetingUrl && (
                        <a
                          href={item.meetingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-sky-300 hover:text-sky-200 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-400/25 transition-colors shrink-0"
                        >
                          <span>{item.meetingName || dict.historyModal.openMeetingBtn}</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      )}

                      {item.contentPreview && (
                        <button
                          type="button"
                          onClick={() => handleCopy(item.id, item.contentPreview ?? '')}
                          title={dict.historyModal.copyTooltip}
                          aria-label={dict.historyModal.copyTooltip}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-300 hover:text-white hover:bg-slate-700/80 transition-colors cursor-pointer"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                          ) : (
                            <Copy className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      )}

                      {!isConfirming ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          title={dict.historyModal.deleteTooltip}
                          aria-label={dict.historyModal.deleteTooltip}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleConfirmDeleteSubmission(item.id)}
                            className="px-2.5 py-1 rounded-md text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors cursor-pointer"
                          >
                            {dict.historyModal.confirmDeleteBtn}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1 rounded-md text-xs font-medium text-slate-200 bg-slate-700 hover:bg-slate-600 border border-slate-600 transition-colors cursor-pointer"
                          >
                            {dict.common.cancel}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {item.errorMessage && (
                    <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs text-rose-200 leading-relaxed">
                      {item.errorMessage}
                    </div>
                  )}

                  {item.contentPreview && (
                    <div className="p-3.5 rounded-lg bg-[#152033] border border-slate-700/80 text-xs font-mono text-slate-100 whitespace-pre-wrap leading-relaxed break-words">
                      {item.contentPreview}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Pagination Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-t border-slate-700/80 bg-[#1B273B]/75 shrink-0">
        <span className="text-xs font-mono text-slate-400 tabular-nums">
          {t('historyModal.pageInfo', {
            page: activeMeta.page,
            totalPages: activeMeta.totalPages,
            total: activeMeta.total,
          })}
        </span>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isLoading || activeMeta.page <= 1}
            onClick={() => setActivePage(Math.max(1, activeMeta.page - 1))}
            className="inline-flex items-center gap-1 min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.14] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{dict.historyModal.prevPage}</span>
          </button>

          <button
            type="button"
            disabled={isLoading || activeMeta.page >= activeMeta.totalPages}
            onClick={() => setActivePage(Math.min(activeMeta.totalPages, activeMeta.page + 1))}
            className="inline-flex items-center gap-1 min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.14] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <span>{dict.historyModal.nextPage}</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
