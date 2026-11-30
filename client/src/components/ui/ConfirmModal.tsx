'use client';

import React, { useId } from 'react';
import { AlertCircle, AlertTriangle, Loader2, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { ModalDialog } from './ModalDialog';

interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  description: string;
  itemLabel?: string | null;
  confirmLabel: string;
  cancelLabel?: string;
  isLoading?: boolean;
  error?: string | null;
  maxWidthClass?: string;
}

export function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  itemLabel,
  confirmLabel,
  cancelLabel,
  isLoading = false,
  error = null,
  maxWidthClass = 'max-w-md',
}: ConfirmModalProps) {
  const { dict } = useTranslation();
  const titleId = useId();

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy={titleId}
      maxWidthClass={maxWidthClass}
      dismissible={!isLoading}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-6 py-5 border-b border-slate-700/80 shrink-0">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-400/30 flex items-center justify-center text-rose-400 shrink-0"
            aria-hidden="true"
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <h2
            id={titleId}
            className="text-base font-semibold text-slate-100 tracking-tight leading-snug"
          >
            {title}
          </h2>
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={onClose}
          aria-label={dict.common.close}
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-700/80 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 disabled:opacity-45"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Body */}
      <div className="p-6 space-y-3.5 overflow-y-auto gp-scroll-area">
        <p className="text-xs text-slate-300 leading-relaxed">{description}</p>

        {itemLabel && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#152033] border border-slate-700/80 text-xs font-mono text-slate-100 break-words">
            {itemLabel}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="break-words">{error}</span>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-700/80 bg-[#0F172A]/65 shrink-0">
        <button
          type="button"
          disabled={isLoading}
          onClick={onClose}
          className="min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.15] transition-colors cursor-pointer disabled:opacity-50"
        >
          {cancelLabel ?? dict.common.cancel}
        </button>

        <button
          type="button"
          disabled={isLoading}
          onClick={() => void onConfirm()}
          className="inline-flex items-center justify-center gap-2 min-h-[36px] px-5 py-1.5 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors cursor-pointer disabled:opacity-50"
        >
          {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
          <span>{confirmLabel}</span>
        </button>
      </div>
    </ModalDialog>
  );
}
