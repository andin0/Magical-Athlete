import React, { useState, useEffect } from 'react';
import { Lock, CheckCircle2 } from 'lucide-react';
import { TRACKS } from '../engine/tracks';
import type { ClientGameView, GameIntent, RacerId } from '../engine/types';
import { RacerCard } from './RacerCard';

interface BlindPickModalProps {
  view: ClientGameView;
  activeControlPlayerId: string | null;
  onSendIntent: (intent: GameIntent) => void;
}

export const BlindPickModal: React.FC<BlindPickModalProps> = ({
  view,
  activeControlPlayerId,
  onSendIntent,
}) => {
  const [selected, setSelected] = useState<RacerId[]>([]);
  const needed = view.players.length === 2 ? 2 : 1;
  const track = TRACKS[view.trackSide];
  const me = view.players.find((p) => p.id === activeControlPlayerId);
  const myStatus = view.blindPickStatus.find((s) => s.playerId === activeControlPlayerId);
  const alreadyLocked = Boolean(myStatus?.hasPicked);

  useEffect(() => {
    setSelected([]);
  }, [activeControlPlayerId, view.raceNumber]);

  const togglePick = (rid: RacerId) => {
    if (alreadyLocked) return;
    setSelected((prev) => {
      if (prev.includes(rid)) return prev.filter((x) => x !== rid);
      if (prev.length >= needed) {
        return needed === 1 ? [rid] : [...prev.slice(1), rid];
      }
      return [...prev, rid];
    });
  };

  const submit = () => {
    if (selected.length !== needed) return;
    onSendIntent({ type: 'BLIND_PICK', racerIds: selected });
  };

  return (
    <div className="max-w-4xl mx-auto p-4 space-y-5">
      <div
        className={`rounded-3xl p-6 border-2 shadow-md ${
          view.trackSide === 'wild'
            ? 'bg-gradient-to-r from-purple-900 to-indigo-900 text-white border-purple-400'
            : 'bg-gradient-to-r from-amber-500 to-orange-500 text-white border-amber-300'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider opacity-85">
              第 {view.raceNumber} / 4 场比赛 · 赛前秘密出战
            </div>
            <h2 className="text-2xl font-black mt-1">{track.zhName}</h2>
            <p className="text-sm opacity-90 mt-1">{track.description}</p>
          </div>
          <div className="bg-black/20 rounded-2xl px-4 py-2.5 text-xs space-y-1">
            <div className="font-bold">赛道特殊格统计</div>
            <div>
              ⭐ 星星格：{track.spaces.filter((s) => s.effect === 'star').length} 个 · 🪨 绊倒格：
              {track.spaces.filter((s) => s.effect === 'trip').length} 个 · ➡️ 箭头格：
              {track.spaces.filter((s) => s.effect === 'arrow').length} 个
            </div>
          </div>
        </div>
      </div>

      {/* Player Lock Status */}
      <div className="bg-white rounded-2xl border-2 border-slate-200 p-4">
        <div className="text-xs font-bold text-slate-600 mb-2">全员锁定进度（全员锁定后同步亮牌！）</div>
        <div className="flex flex-wrap gap-2">
          {view.players.map((p) => {
            const st = view.blindPickStatus.find((s) => s.playerId === p.id);
            return (
              <div
                key={p.id}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  st?.hasPicked
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-slate-50 border-slate-200 text-slate-600'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                {p.name}
                {st?.hasPicked ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <span className="text-slate-400">思考中...</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* My Roster Selection */}
      {me && (
        <div className="bg-white rounded-2xl border-2 border-amber-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-black text-slate-900">
              {me.name} 的出战选择（需选 {needed} 名未出战选手）
            </h3>
            {alreadyLocked && (
              <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-100 px-3 py-1 rounded-full">
                <Lock className="w-3.5 h-3.5" /> 已锁定，等待其他玩家
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {me.roster.map((rid) => {
              const used = me.usedRacers.includes(rid);
              const isSelected =
                selected.includes(rid) || (alreadyLocked && (myStatus?.racerIds?.includes(rid) ?? false));
              return (
                <RacerCard
                  key={rid}
                  racerId={rid}
                  disabled={used || alreadyLocked}
                  selected={isSelected}
                  badgeText={used ? '已出战过' : undefined}
                  onClick={used || alreadyLocked ? undefined : () => togglePick(rid)}
                />
              );
            })}
          </div>

          {!alreadyLocked && (
            <button
              type="button"
              disabled={selected.length !== needed}
              onClick={submit}
              className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-45 text-white font-black text-sm shadow transition cursor-pointer"
            >
              锁定出战阵容 ({selected.length} / {needed})
            </button>
          )}
        </div>
      )}
    </div>
  );
};
