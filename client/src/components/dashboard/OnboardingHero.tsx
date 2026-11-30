'use client';

import React from 'react';
import { CheckCircle2, GitBranch, RefreshCw, Sparkles } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { ShowcaseCard } from '../ui/ShowcaseCard';

interface OnboardingHeroProps {
  onConnectClick: () => void;
}

export function OnboardingHero({ onConnectClick }: OnboardingHeroProps) {
  const { dict } = useTranslation();

  return (
    <div className="flex-1 flex flex-col items-center justify-center py-10 sm:py-16">
      <ShowcaseCard tiltStrength={0.75} className="w-full max-w-xl p-6 sm:p-8 gp-fade-in">
        <div className="flex flex-col items-center text-center space-y-5">
          <div
            className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center text-sky-400 shadow-[0_0_24px_rgba(56,189,248,0.2)]"
            aria-hidden="true"
          >
            <GitBranch className="w-6 h-6" />
          </div>

          <div className="space-y-2 max-w-md">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-100">
              {dict.onboarding.title}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              {dict.onboarding.description}
            </p>
          </div>

          <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-left">
            <div className="p-3 rounded-xl bg-[#253349]/65 border border-slate-600/75 space-y-1.5">
              <RefreshCw className="w-4 h-4 text-sky-400" aria-hidden="true" />
              <p className="text-xs text-slate-200 leading-snug">{dict.onboarding.featureSync}</p>
            </div>
            <div className="p-3 rounded-xl bg-[#253349]/65 border border-slate-600/75 space-y-1.5">
              <Sparkles className="w-4 h-4 text-indigo-400" aria-hidden="true" />
              <p className="text-xs text-slate-200 leading-snug">{dict.onboarding.featureAi}</p>
            </div>
            <div className="p-3 rounded-xl bg-[#253349]/65 border border-slate-600/75 space-y-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <p className="text-xs text-slate-200 leading-snug">{dict.onboarding.featureExport}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onConnectClick}
            className="gp-cta-shimmer inline-flex items-center justify-center gap-2 min-h-[42px] px-6 py-2.5 rounded-xl text-sm font-semibold text-slate-950 bg-sky-500 hover:bg-sky-400 active:scale-[0.98] transition-all cursor-pointer shadow-[0_8px_24px_-6px_rgba(14,165,233,0.45)]"
          >
            <GitBranch className="w-4 h-4" aria-hidden="true" />
            <span>{dict.onboarding.connectNow}</span>
          </button>
        </div>
      </ShowcaseCard>
    </div>
  );
}
