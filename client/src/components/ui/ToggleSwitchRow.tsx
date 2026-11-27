'use client';

import React from 'react';

interface ToggleSwitchRowProps {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}

/**
 * Accessible horizontal toggle switch row for settings sections.
 */
export function ToggleSwitchRow({
  id,
  label,
  description,
  checked,
  disabled = false,
  onChange,
  className = '',
}: ToggleSwitchRowProps) {
  return (
    <div className={`flex items-start justify-between gap-4 px-4 py-3 ${className}`}>
      <div className="min-w-0">
        <label htmlFor={id} className="block text-xs font-medium text-slate-200 cursor-pointer">
          {label}
        </label>
        {description && (
          <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">{description}</p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#1E293B] ${
          checked
            ? 'bg-sky-500 border-sky-400'
            : 'bg-slate-700 border-slate-500 hover:border-slate-400'
        }`}
      >
        <span
          aria-hidden="true"
          className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}
