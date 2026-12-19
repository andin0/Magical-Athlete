import React from 'react';
import { RACERS } from '../engine/racers';
import type { RacerId } from '../engine/types';

const CATEGORY_META = {
  dice: { label: '骰面', cls: 'bg-purple-100 text-purple-800 border-purple-200' },
  speed: { label: '加速', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
  disrupt: { label: '干扰', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  chaos: { label: '混沌', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  meta: { label: '机制', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
} as const;

interface RacerCardProps {
  racerId: RacerId;
  selected?: boolean;
  disabled?: boolean;
  compact?: boolean;
  badgeText?: string;
  onClick?: () => void;
}

export const RacerCard: React.FC<RacerCardProps> = ({
  racerId,
  selected,
  disabled,
  compact,
  badgeText,
  onClick,
}) => {
  const racer = RACERS[racerId];
  const cat = CATEGORY_META[racer.category];

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`group relative text-left rounded-2xl border-2 transition-all duration-150 ${
        compact ? 'p-2.5' : 'p-3.5'
      } ${
        disabled
          ? 'opacity-45 cursor-not-allowed bg-slate-100 border-slate-200'
          : selected
          ? 'bg-amber-100 border-amber-500 shadow-md ring-2 ring-amber-400/60 -translate-y-0.5'
          : onClick
          ? 'bg-white border-slate-200 hover:border-amber-400 hover:shadow-md hover:-translate-y-0.5 cursor-pointer'
          : 'bg-white border-slate-200'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={compact ? 'text-2xl' : 'text-3xl'}>{racer.emoji}</span>
          <div className="min-w-0">
            <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
              <span>{racer.zhName}</span>
            </div>
            <div className="text-[11px] text-slate-500 truncate">{racer.name}</div>
          </div>
        </div>
        <span className={`shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${cat.cls}`}>
          {cat.label}
        </span>
      </div>

      {!compact && (
        <div className="mt-2.5">
          <div className="text-xs font-bold text-amber-800 mb-0.5">
            【{racer.zhPowerName}】
            {racer.isOptional && (
              <span className="ml-1 text-[10px] font-normal px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded">
                可选
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">{racer.description}</p>
        </div>
      )}

      {badgeText && (
        <span className="absolute -top-2 -right-2 bg-slate-900 text-white text-[10px] font-bold px-2 py-0.5 rounded-full shadow">
          {badgeText}
        </span>
      )}
    </button>
  );
};
