'use client';

import React from 'react';
import { Building2, Check, User } from 'lucide-react';

export interface CommitScopeChip {
  key: string;
  ownerType: 'personal' | 'organization';
  owner: string;
  label: string;
  avatarUrl?: string | null;
  totalCount: number;
  selectedCount: number;
}

interface CommitScopeChipsProps {
  chips: readonly CommitScopeChip[];
  onToggle: (chip: CommitScopeChip) => void;
  disabled?: boolean;
}

export function CommitScopeChips({ chips, onToggle, disabled = false }: CommitScopeChipsProps) {
  if (chips.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.map((chip) => {
        const isActive = chip.selectedCount > 0;
        const countLabel =
          chip.selectedCount === chip.totalCount || chip.selectedCount === 0
            ? `${chip.totalCount}`
            : `${chip.selectedCount}/${chip.totalCount}`;

        return (
          <button
            key={chip.key}
            type="button"
            aria-pressed={isActive}
            disabled={disabled}
            onClick={() => onToggle(chip)}
            className={`inline-flex items-center gap-1.5 min-h-[28px] px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              isActive
                ? 'bg-sky-500/20 text-sky-200 border-sky-400/45'
                : 'bg-[#1B273B]/75 text-slate-400 border-slate-600/75 hover:text-slate-200 hover:border-slate-500'
            }`}
          >
            {chip.avatarUrl ? (
              <img
                src={chip.avatarUrl}
                alt=""
                className="w-3.5 h-3.5 rounded-sm object-cover shrink-0"
              />
            ) : chip.ownerType === 'personal' ? (
              <User className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
            ) : (
              <Building2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate max-w-[200px]">{chip.label}</span>
            <span className="font-mono text-xs opacity-80 tabular-nums">({countLabel})</span>
            {isActive && <Check className="w-3 h-3 text-sky-300 shrink-0" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
