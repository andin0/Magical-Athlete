import React from 'react';
import type { OverlayStage, PowerOverlayEvent } from '../hooks/useRacePlayback';

const CATEGORY_THEME: Record<
  PowerOverlayEvent['category'],
  { badge: string; border: string; accent: string; bar: string; label: string }
> = {
  dice: {
    badge: 'bg-purple-400 text-slate-950',
    border: 'border-purple-300',
    accent: 'text-purple-200',
    bar: 'bg-purple-400',
    label: '骰面技能',
  },
  speed: {
    badge: 'bg-sky-400 text-slate-950',
    border: 'border-sky-300',
    accent: 'text-sky-200',
    bar: 'bg-sky-400',
    label: '加速技能',
  },
  disrupt: {
    badge: 'bg-rose-400 text-slate-950',
    border: 'border-rose-300',
    accent: 'text-rose-200',
    bar: 'bg-rose-400',
    label: '干扰技能',
  },
  chaos: {
    badge: 'bg-amber-300 text-slate-950',
    border: 'border-amber-300',
    accent: 'text-amber-200',
    bar: 'bg-amber-300',
    label: '混沌技能',
  },
  meta: {
    badge: 'bg-emerald-300 text-slate-950',
    border: 'border-emerald-300',
    accent: 'text-emerald-200',
    bar: 'bg-emerald-300',
    label: '机制技能',
  },
};

interface PowerPopupOverlayProps {
  event: PowerOverlayEvent;
  stage: OverlayStage;
  onDismiss: () => void;
}

export const PowerPopupOverlay: React.FC<PowerPopupOverlayProps> = ({
  event,
  stage,
  onDismiss,
}) => {
  const theme = CATEGORY_THEME[event.category];

  return (
    <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center pb-[12vh] px-4">
      <div
        role="status"
        aria-live="polite"
        onClick={onDismiss}
        title="点击立即查看下一条"
        className={`pointer-events-auto cursor-pointer select-none max-w-[380px] w-full ${
          stage === 'exiting' ? 'animate-power-card-out' : 'animate-power-card-in'
        }`}
      >
        <div
          className={`relative overflow-hidden rounded-[26px] bg-[#151722]/96 border-[3px] ${theme.border} shadow-[0_20px_50px_rgba(0,0,0,0.52)] backdrop-blur-sm text-white`}
        >
          {/* Top header bar */}
          <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-2">
            <span
              className={`text-[10px] font-black tracking-wider uppercase px-2.5 py-0.5 rounded-full border-2 border-slate-950 ${theme.badge}`}
            >
              {event.badgeLabel ?? `⚡ ${theme.label}发动`}
            </span>
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black text-white border border-white/20 max-w-[140px] truncate"
              style={{ backgroundColor: event.actorColor }}
            >
              <span className="truncate">{event.actorPlayerName}</span>
              {event.isMine && <span className="opacity-90">(我)</span>}
            </span>
          </div>

          {/* Racer identity + power name */}
          <div className="px-5 pb-3 flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-white/95 border-[3px] border-slate-950 shadow-[0_3px_0_rgba(0,0,0,0.65)] flex items-center justify-center text-3xl shrink-0">
              {event.actorEmoji}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-300 truncate">
                {event.actorName}
              </div>
              <div className={`text-xl font-black tracking-tight leading-tight ${theme.accent}`}>
                【{event.powerName}】
              </div>
            </div>
          </div>

          {/* Specific event detail */}
          <div className="mx-5 mb-2.5 px-3 py-2 rounded-xl bg-white/10 border border-white/10 text-xs font-bold text-white leading-relaxed">
            {event.detailMessage}
          </div>

          {/* Skill rule explanation for everyone */}
          <div className="px-5 pb-3.5 flex items-end justify-between gap-2">
            <div className="text-[11px] leading-relaxed text-slate-300">
              <span className="font-black text-amber-300 mr-1">效果：</span>
              {event.description}
            </div>
            <span className="text-[9px] font-bold text-white/45 whitespace-nowrap shrink-0">
              点击跳过 →
            </span>
          </div>

          {/* Auto-advance progress bar */}
          <div className="h-1 w-full bg-white/10">
            <div
              key={event.id}
              className={`h-full ${theme.bar} animate-popup-progress`}
              style={{ animationDuration: `${event.durationMs}ms` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
