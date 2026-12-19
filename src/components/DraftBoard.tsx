import React from 'react';
import type { ClientGameView, GameIntent, RacerId } from '../engine/types';
import { RacerCard } from './RacerCard';

interface DraftBoardProps {
  view: ClientGameView;
  activeControlPlayerId: string | null;
  onSendIntent: (intent: GameIntent) => void;
}

export const DraftBoard: React.FC<DraftBoardProps> = ({
  view,
  activeControlPlayerId,
  onSendIntent,
}) => {
  const currentPickerId = view.draftSequence[view.draftStep];
  const currentPicker = view.players.find((p) => p.id === currentPickerId);
  const isMyTurn = currentPickerId === activeControlPlayerId;
  const picksPerPlayer = view.players.length === 2 ? 8 : 4;

  const handlePick = (racerId: RacerId) => {
    if (!isMyTurn) return;
    onSendIntent({ type: 'DRAFT_PICK', racerId });
  };

  return (
    <div className="max-w-7xl mx-auto p-4 space-y-5">
      {/* Banner */}
      <div className="bg-white rounded-2xl border-2 border-amber-200 shadow-sm p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-bold text-amber-700">
            第一阶段 · 蛇形选秀（第 {view.draftStep + 1} / {view.draftSequence.length} 顺位，每人选 {picksPerPlayer} 位选手）
          </div>
          <h2 className="text-xl font-black text-slate-900 mt-0.5 flex items-center gap-2">
            当前选秀玩家：
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-white text-sm"
              style={{ backgroundColor: currentPicker?.color ?? '#64748b' }}
            >
              {currentPicker?.name}
            </span>
            {isMyTurn ? (
              <span className="text-sm text-emerald-600 animate-pulse">✨ 请选择一名选手加入战队！</span>
            ) : (
              <span className="text-sm text-slate-500">等待对方挑选...</span>
            )}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {view.draftSequence.slice(view.draftStep, view.draftStep + 6).map((pid, idx) => {
            const p = view.players.find((pl) => pl.id === pid);
            return (
              <span
                key={`${pid}-${idx}`}
                className={`text-xs px-2 py-1 rounded-lg font-bold border ${
                  idx === 0 ? 'ring-2 ring-amber-400 bg-amber-50 border-amber-400' : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                {idx === 0 ? '👉 ' : ''}
                {p?.name}
              </span>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        {/* Candidate Pool */}
        <div className="lg:col-span-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {view.draftPool.map((rid) => (
              <RacerCard
                key={rid}
                racerId={rid}
                disabled={!isMyTurn}
                onClick={isMyTurn ? () => handlePick(rid) : undefined}
              />
            ))}
          </div>
        </div>

        {/* Player Rosters */}
        <div className="space-y-3">
          <h3 className="text-sm font-black text-slate-800 px-1">各玩家已选战队</h3>
          {view.players.map((p) => (
            <div
              key={p.id}
              className={`rounded-2xl border-2 p-3 bg-white ${
                p.id === currentPickerId ? 'border-amber-400 shadow' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full" style={{ backgroundColor: p.color }} />
                  <span className="font-bold text-sm text-slate-900">{p.name}</span>
                </div>
                <span className="text-xs font-semibold text-slate-500">
                  {p.roster.length} / {picksPerPlayer}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {p.roster.length === 0 ? (
                  <div className="text-xs text-slate-400 italic py-1">尚未挑选选手</div>
                ) : (
                  p.roster.map((rid) => <RacerCard key={rid} racerId={rid} compact />)
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
