import React, { useEffect, useRef, useState } from 'react';
import type { LogEntry } from '../engine/types';
import { DiceFace } from './DiceFace';

interface DiceRollEvent {
  id: string;
  mode: 'single' | 'duel';
  isReroll?: boolean;
  actorLabel: string;
  value: number;
  opponentLabel?: string;
  opponentValue?: number;
}

function parseRollEvent(entry: LogEntry): DiceRollEvent | null {
  if (entry.kind === 'roll') {
    const match = entry.message.match(/🎲\s*(.+?)\s*(重掷出了|掷出了)\s*(\d+)/);
    if (!match) return null;
    const val = Number(match[3]);
    if (!Number.isFinite(val) || val < 1 || val > 6) return null;
    return {
      id: entry.id,
      mode: 'single',
      isReroll: match[2] === '重掷出了',
      actorLabel: match[1].trim(),
      value: val,
    };
  }

  if (entry.kind === 'power' && entry.message.includes('发起决斗')) {
    const match = entry.message.match(
      /发起决斗！\s*(.+?)\s*掷出\s*(\d+)\s*vs\s*(.+?)\s*掷出\s*(\d+)/
    );
    if (!match) return null;
    const v1 = Number(match[2]);
    const v2 = Number(match[4]);
    if (v1 < 1 || v1 > 6 || v2 < 1 || v2 > 6) return null;
    return {
      id: entry.id,
      mode: 'duel',
      actorLabel: match[1].trim(),
      value: v1,
      opponentLabel: match[3].trim(),
      opponentValue: v2,
    };
  }

  return null;
}

interface DiceRollOverlayProps {
  logs: LogEntry[];
  raceNumber: number;
}

export const DiceRollOverlay: React.FC<DiceRollOverlayProps> = ({ logs, raceNumber }) => {
  const seenIdsRef = useRef<Set<string> | null>(null);
  const queueRef = useRef<DiceRollEvent[]>([]);
  const [activeEvent, setActiveEvent] = useState<DiceRollEvent | null>(null);
  const [stage, setStage] = useState<'rolling' | 'landed' | 'exiting'>('rolling');
  const [displayValue, setDisplayValue] = useState<number>(1);
  const [displayOpponentValue, setDisplayOpponentValue] = useState<number>(1);
  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  };

  const playNext = () => {
    const next = queueRef.current.shift() ?? null;
    if (!next) {
      setActiveEvent(null);
      return;
    }

    clearTimers();
    setActiveEvent(next);
    setStage('rolling');
    setDisplayValue(((next.value + 2) % 6) + 1);
    setDisplayOpponentValue(((next.opponentValue ?? 1) % 6) + 1);

    // Rapidly tumble through fake faces for ~720ms
    const cycleSteps = [0, 80, 160, 240, 325, 415, 515, 620];
    cycleSteps.forEach((delay, idx) => {
      const t = window.setTimeout(() => {
        // Ensure visible face always changes every frame
        setDisplayValue((prev) => {
          const cand = 1 + ((Math.floor(Math.random() * 5) + prev) % 6);
          return cand;
        });
        if (next.mode === 'duel') {
          setDisplayOpponentValue((prev) => {
            const cand = 1 + ((Math.floor(Math.random() * 5) + prev + idx) % 6);
            return cand;
          });
        }
      }, delay);
      timersRef.current.push(t);
    });

    // Snap & celebrate final rolled face
    timersRef.current.push(
      window.setTimeout(() => {
        setDisplayValue(next.value);
        if (next.opponentValue) setDisplayOpponentValue(next.opponentValue);
        setStage('landed');
      }, 740)
    );

    // Begin smooth exit
    timersRef.current.push(
      window.setTimeout(() => {
        setStage('exiting');
      }, 1780)
    );

    // Done -> play next queued event if any
    timersRef.current.push(
      window.setTimeout(() => {
        playNext();
      }, 2060)
    );
  };

  // Detect only newly added roll log entries
  useEffect(() => {
    if (seenIdsRef.current === null) {
      seenIdsRef.current = new Set(logs.map((l) => l.id));
      return;
    }

    const newEvents: DiceRollEvent[] = [];
    for (const entry of logs) {
      if (seenIdsRef.current.has(entry.id)) continue;
      seenIdsRef.current.add(entry.id);
      const ev = parseRollEvent(entry);
      if (ev) newEvents.push(ev);
    }

    if (newEvents.length > 0) {
      // Avoid piling up stale animations if reconnecting with a huge burst
      const capped = newEvents.slice(-2);
      queueRef.current.push(...capped);
      if (!activeEvent) {
        playNext();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logs]);

  // Clear queue if race changes
  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [raceNumber]);

  if (!activeEvent) return null;

  const isSix = stage !== 'rolling' && activeEvent.value === 6 && activeEvent.mode === 'single';
  const isOne = stage !== 'rolling' && activeEvent.value === 1 && activeEvent.mode === 'single';

  const singleVariant =
    stage === 'rolling'
      ? activeEvent.isReroll
        ? 'indigo'
        : 'cream'
      : isSix
      ? 'amber'
      : isOne
      ? 'rose'
      : 'cream';

  const handleDismiss = () => {
    clearTimers();
    playNext();
  };

  return (
    <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center pb-[12vh] px-4">
      <div
        role="status"
        aria-live="polite"
        onClick={handleDismiss}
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
                activeEvent.mode === 'duel'
                  ? 'bg-rose-500 text-white'
                  : activeEvent.isReroll
                  ? 'bg-indigo-400 text-slate-950'
                  : 'bg-amber-300 text-slate-950'
              }`}
            >
              {activeEvent.mode === 'duel'
                ? '⚔️ 决斗掷骰'
                : activeEvent.isReroll
                ? '🎲 重新掷骰'
                : '🎲 掷骰子'}
            </span>
          </div>

          {/* Actor */}
          {activeEvent.mode === 'single' ? (
            <>
              <div className="relative z-10 text-xs font-bold text-slate-200 max-w-[240px] truncate text-center">
                {activeEvent.actorLabel}
              </div>

              <div
                className={`relative z-10 my-1 ${
                  stage === 'rolling' ? 'animate-dice-tumble' : 'animate-dice-pop'
                }`}
              >
                <DiceFace
                  value={stage === 'rolling' ? displayValue : activeEvent.value}
                  size="xl"
                  variant={singleVariant}
                  rolling={stage === 'rolling'}
                />
              </div>

              <div className="relative z-10 h-6 flex items-center justify-center">
                {stage === 'rolling' ? (
                  <span className="text-xs font-bold text-amber-200/90 tracking-widest animate-pulse">
                    翻滚中...
                  </span>
                ) : (
                  <span
                    className={`text-lg font-black tracking-wide ${
                      isSix
                        ? 'text-amber-300'
                        : isOne
                        ? 'text-rose-300'
                        : 'text-white'
                    }`}
                  >
                    {isSix
                      ? `✨ 大成功！${activeEvent.value} 点！`
                      : isOne
                      ? `😅 只有 ${activeEvent.value} 点...`
                      : `前进 ${activeEvent.value} 点！`}
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="relative z-10 flex items-center gap-5 my-1">
              <div className="flex flex-col items-center gap-2">
                <span className="text-[11px] font-bold text-amber-200 max-w-[100px] truncate">
                  {activeEvent.actorLabel}
                </span>
                <div className={stage === 'rolling' ? 'animate-dice-tumble' : 'animate-dice-pop'}>
                  <DiceFace
                    value={stage === 'rolling' ? displayValue : activeEvent.value}
                    size="lg"
                    variant={
                      stage !== 'rolling' && activeEvent.value >= (activeEvent.opponentValue ?? 0)
                        ? 'amber'
                        : 'cream'
                    }
                    rolling={stage === 'rolling'}
                  />
                </div>
                <span className="text-xs font-black text-white">
                  {stage === 'rolling' ? '...' : `${activeEvent.value} 点`}
                </span>
              </div>

              <span className="text-xl font-black text-rose-400 italic">VS</span>

              <div className="flex flex-col items-center gap-2">
                <span className="text-[11px] font-bold text-sky-200 max-w-[100px] truncate">
                  {activeEvent.opponentLabel}
                </span>
                <div className={stage === 'rolling' ? 'animate-dice-tumble' : 'animate-dice-pop'}>
                  <DiceFace
                    value={
                      stage === 'rolling'
                        ? displayOpponentValue
                        : activeEvent.opponentValue ?? 1
                    }
                    size="lg"
                    variant={
                      stage !== 'rolling' && (activeEvent.opponentValue ?? 0) > activeEvent.value
                        ? 'amber'
                        : 'indigo'
                    }
                    rolling={stage === 'rolling'}
                  />
                </div>
                <span className="text-xs font-black text-white">
                  {stage === 'rolling' ? '...' : `${activeEvent.opponentValue} 点`}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
