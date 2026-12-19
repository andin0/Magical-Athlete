import React from 'react';
import { getPlayerScore } from '../engine/engine';
import { RACERS } from '../engine/racers';
import type { ClientGameView } from '../engine/types';

interface PlayerHudProps {
  view: ClientGameView;
  displayPositions?: Record<string, number>;
}

export const PlayerHud: React.FC<PlayerHudProps> = ({ view, displayPositions }) => {
  return (
    <div className="bg-white rounded-3xl border-2 border-slate-200 p-4 space-y-3 shadow-sm">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-black text-slate-900">选手与积分榜</h3>
        <span className="text-[11px] font-semibold text-slate-500">共 4 场</span>
      </div>

      <div className="space-y-2.5">
        {view.players.map((p) => {
          const score = getPlayerScore(p);
          const myActive = view.activeRacers.filter((r) => r.playerId === p.id);
          return (
            <div
              key={p.id}
              className="p-3 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                  <span className="font-bold text-sm text-slate-900 truncate">{p.name}</span>
                  {p.id === view.myPlayerId && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-bold">
                      我
                    </span>
                  )}
                  {!p.connected && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">
                      离线
                    </span>
                  )}
                </div>
                <span className="text-sm font-black text-amber-700 shrink-0">{score} 分</span>
              </div>

              {/* Chips summary */}
              <div className="flex items-center gap-2 text-[11px] text-slate-600 flex-wrap">
                {p.chips.gold.length > 0 && <span>🥇 {p.chips.gold.join('+')}</span>}
                {p.chips.silver.length > 0 && <span>🥈 {p.chips.silver.join('+')}</span>}
                {p.chips.bronze1 > 0 && <span>🥉 ×{p.chips.bronze1}</span>}
                {myActive.map((a) => (
                  <span
                    key={a.entryId}
                    className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-semibold"
                  >
                    {RACERS[a.baseRacerId].emoji} 第{displayPositions?.[a.entryId] ?? a.position}格
                    {a.sisyphusChips > 0 ? ` (🪨×${a.sisyphusChips})` : ''}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
