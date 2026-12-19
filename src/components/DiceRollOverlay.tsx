import React from 'react';
import type {
  DiceOverlayEvent,
  DuelOverlayEvent,
  OverlayStage,
} from '../hooks/useRacePlayback';
import { DiceFace } from './DiceFace';

interface DiceRollOverlayProps {
  event: DiceOverlayEvent | DuelOverlayEvent;
  stage: OverlayStage;
  displayValue: number;
  displayOpponentValue: number;
  onDismiss: () => void;
}

export const DiceRollOverlay: React.FC<DiceRollOverlayProps> = ({
  event,
  stage,
  displayValue,
  displayOpponentValue,
  onDismiss,
}) => {
  const isSix = stage !== 'rolling' && event.value === 6 && event.kind === 'dice';
  const isOne = stage !== 'rolling' && event.value === 1 && event.kind === 'dice';

  const singleVariant =
    stage === 'rolling'
      ? event.kind === 'dice' && event.isReroll
        ? 'indigo'
        : 'cream'
      : isSix
      ? 'amber'
      : isOne
      ? 'rose'
      : 'cream';

  return (
    <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center pb-[12vh] px-4">
      <div
        role="status"
        aria-live="polite"
        onClick={onDismiss}
        title="点击立即关闭"
        className={`pointer-events-auto cursor-pointer select-none ${
          stage === 'exiting' ? 'animate-dice-overlay-out' : 'animate-dice-overlay-in'
        }`}
      >
        <div className="relative flex flex-col items-center gap-3 px-7 py-5 rounded-[28px] bg-[#16171d]/95 border-[3px] border-white shadow-[0_18px_48px_rgba(0,0,0,0.45)] backdrop-blur-sm min-w-[240px]">
          {/* Subtle starburst halo when landed */}
          {stage === 'landed' && (
            <div
              className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-36 h-36 rounded-full animate-dice-burst ${
                isSix
                  ? 'bg-amber-400/50'
                  : isOne
                  ? 'bg-rose-500/40'
                  : 'bg-sky-400/35'
              }`}
            />
          )}

          {/* Header tag */}
          <div className="relative z-10 flex items-center gap-2">
            <span
              className={`text-[11px] font-black tracking-wider uppercase px-2.5 py-0.5 rounded-full border-2 border-slate-900 ${
                event.kind === 'duel'
                  ? 'bg-rose-500 text-white'
                  : event.isReroll
                  ? 'bg-indigo-400 text-slate-950'
                  : 'bg-amber-300 text-slate-950'
              }`}
            >
              {event.kind === 'duel'
                ? '⚔️ 决斗掷骰'
                : event.isReroll
                ? '🎲 重新掷骰'
                : '🎲 掷骰子'}
            </span>
          </div>

          {event.kind === 'dice' ? (
            <>
              <div className="relative z-10 text-xs font-bold text-slate-200 max-w-[240px] truncate text-center">
                {event.actorLabel}
              </div>

              <div
                className={`relative z-10 my-1 ${
                  stage === 'rolling' ? 'animate-dice-tumble' : 'animate-dice-pop'
                }`}
              >
                <DiceFace
                  value={stage === 'rolling' ? displayValue : event.value}
                  size="xl"
                  variant={singleVariant}
                  rolling={stage === 'rolling'}
                />
              </div>

              <div className="relative z-10 min-h-[24px] flex flex-col items-center justify-center gap-1">
                {stage === 'rolling' ? (
                  <span className="text-xs font-bold text-amber-200/90 tracking-widest animate-pulse">
                    翻滚中...
                  </span>
                ) : event.actualSteps !== undefined ? (
                  <>
                    <span
                      className={`text-lg font-black tracking-wide leading-tight ${
                        event.actualSteps > event.value
                          ? 'text-emerald-300'
                          : event.actualSteps < event.value
                          ? 'text-rose-300'
                          : 'text-white'
                      }`}
                    >
                      实际移动 {event.actualSteps} 格！
                    </span>
                    {event.modifierFormula && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/15 text-amber-200 leading-none">
                        骰子 {event.modifierFormula} 格
                      </span>
                    )}
                  </>
                ) : (
                  <span
                    className={`text-lg font-black tracking-wide ${
                      isSix ? 'text-amber-300' : isOne ? 'text-rose-300' : 'text-white'
                    }`}
                  >
                    {isSix
                      ? `✨ 大成功！${event.value} 点！`
                      : isOne
                      ? `😅 只有 ${event.value} 点...`
                      : `前进 ${event.value} 格！`}
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="relative z-10 flex items-center gap-5 my-1">
              <div className="flex flex-col items-center gap-2">
                <span className="text-[11px] font-bold text-amber-200 max-w-[100px] truncate">
                  {event.actorLabel}
                </span>
                <div className={stage === 'rolling' ? 'animate-dice-tumble' : 'animate-dice-pop'}>
                  <DiceFace
                    value={stage === 'rolling' ? displayValue : event.value}
                    size="lg"
                    variant={
                      stage !== 'rolling' && event.value >= event.opponentValue
                        ? 'amber'
                        : 'cream'
                    }
                    rolling={stage === 'rolling'}
                  />
                </div>
                <span className="text-xs font-black text-white">
                  {stage === 'rolling' ? '...' : `${event.value} 点`}
                </span>
              </div>

              <span className="text-xl font-black text-rose-400 italic">VS</span>

              <div className="flex flex-col items-center gap-2">
                <span className="text-[11px] font-bold text-sky-200 max-w-[100px] truncate">
                  {event.opponentLabel}
                </span>
                <div className={stage === 'rolling' ? 'animate-dice-tumble' : 'animate-dice-pop'}>
                  <DiceFace
                    value={stage === 'rolling' ? displayOpponentValue : event.opponentValue}
                    size="lg"
                    variant={
                      stage !== 'rolling' && event.opponentValue > event.value
                        ? 'amber'
                        : 'indigo'
                    }
                    rolling={stage === 'rolling'}
                  />
                </div>
                <span className="text-xs font-black text-white">
                  {stage === 'rolling' ? '...' : `${event.opponentValue} 点`}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
