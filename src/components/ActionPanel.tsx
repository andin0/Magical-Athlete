import React from 'react';
import { Dices, FastForward, Trophy, RotateCcw, SkipForward } from 'lucide-react';
import { getEffectivePower, getPlayerScore } from '../engine/engine';
import { RACERS } from '../engine/racers';
import type { ClientGameView, GameIntent, PendingPrompt } from '../engine/types';
import { DiceFace } from './DiceFace';
import { RacerCard } from './RacerCard';

interface ActionPanelProps {
  view: ClientGameView;
  activeControlPlayerId: string | null;
  isHostOrLocal: boolean;
  isPlaying?: boolean;
  onSendIntent: (intent: GameIntent) => void;
}

export const ActionPanel: React.FC<ActionPanelProps> = ({
  view,
  activeControlPlayerId,
  isHostOrLocal,
  isPlaying = false,
  onSendIntent,
}) => {
  // Hold off showing the next turn / decision / race-end panel until all dice, popups, and hops finish!
  if (isPlaying) {
    return (
      <div className="bg-white rounded-3xl border-2 border-amber-200 shadow-sm p-5 flex items-center justify-center gap-3 text-amber-800 font-bold text-sm min-h-[112px]">
        <span className="w-4 h-4 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
        <span>动画与技能结算中...（点击上方弹窗可加速跳过）</span>
      </div>
    );
  }

  // 1. Race End / Game Over screen
  if (view.phase === 'RACE_END' || view.phase === 'GAME_OVER') {
    const lastRace = view.raceHistory[view.raceHistory.length - 1];
    const sortedPlayers = [...view.players].sort((a, b) => getPlayerScore(b) - getPlayerScore(a));

    return (
      <div className="bg-white rounded-3xl border-2 border-amber-300 shadow-md p-5 space-y-4">
        <div className="flex items-center gap-2 text-amber-700 font-black text-lg">
          <Trophy className="w-6 h-6 text-amber-500" />
          {view.phase === 'GAME_OVER' ? '🎉 终极颁奖典礼 · 4 场总冠军揭晓！' : `🏁 第 ${view.raceNumber} 场比赛结束！`}
        </div>

        {lastRace && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-300">
              <div className="text-xs font-bold text-amber-800">🥇 本场冠军 (+{lastRace.goldPoints} 分)</div>
              <div className="font-black text-base mt-1">
                {lastRace.firstRacerId
                  ? `${RACERS[lastRace.firstRacerId].emoji} ${RACERS[lastRace.firstRacerId].zhName} (${
                      view.players.find((p) => p.id === lastRace.firstPlayerId)?.name
                    })`
                  : '无'}
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-50 border-2 border-slate-200">
              <div className="text-xs font-bold text-slate-600">🥈 本场亚军 (+{lastRace.silverPoints} 分)</div>
              <div className="font-black text-base mt-1">
                {lastRace.secondRacerId
                  ? `${RACERS[lastRace.secondRacerId].emoji} ${RACERS[lastRace.secondRacerId].zhName} (${
                      view.players.find((p) => p.id === lastRace.secondPlayerId)?.name
                    })`
                  : '无'}
              </div>
            </div>
          </div>
        )}

        {view.phase === 'GAME_OVER' && (
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-600">最终积分排行榜</div>
            {sortedPlayers.map((p, idx) => (
              <div
                key={p.id}
                className={`flex items-center justify-between p-3 rounded-xl border-2 ${
                  idx === 0 ? 'bg-amber-100 border-amber-400' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center gap-2.5 font-bold">
                  <span className="text-lg">{idx === 0 ? '👑' : `#${idx + 1}`}</span>
                  <span className="w-3 h-3 rounded-full" style={{ backgroundColor: p.color }} />
                  <span>{p.name}</span>
                </div>
                <span className="text-lg font-black text-amber-700">{getPlayerScore(p)} 分</span>
              </div>
            ))}
          </div>
        )}

        {isHostOrLocal ? (
          view.phase === 'RACE_END' ? (
            <button
              type="button"
              onClick={() => onSendIntent({ type: 'NEXT_RACE' })}
              className="w-full py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white font-black text-sm shadow inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <FastForward className="w-4 h-4" /> 进入第 {view.raceNumber + 1} 场比赛
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSendIntent({ type: 'RESTART_GAME' })}
              className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" /> 再开一局！
            </button>
          )
        ) : (
          <div className="text-center text-xs font-bold text-slate-500 py-2">
            等待房主继续...
          </div>
        )}
      </div>
    );
  }

  // 2. Pending Prompt Resolution (Before Race or During Turn)
  const currentPrompt = view.pendingPrompts[0];
  if (currentPrompt) {
    return (
      <PromptPanel
        view={view}
        prompt={currentPrompt}
        isMine={currentPrompt.playerId === activeControlPlayerId}
        isHostOrLocal={isHostOrLocal}
        onSendIntent={onSendIntent}
      />
    );
  }

  // 3. Normal Turn Roll Panel
  const activeRacer = view.activeRacers.find((r) => r.entryId === view.turn?.activeEntryId);
  if (!activeRacer || !view.turn) return null;

  const activePlayer = view.players.find((p) => p.id === activeRacer.playerId);
  const isMyTurn = activeRacer.playerId === activeControlPlayerId;
  const effPower = getEffectivePower(view, activeRacer);
  const baseDef = RACERS[activeRacer.baseRacerId];
  const effDef = RACERS[effPower];

  return (
    <div className="bg-white rounded-3xl border-2 border-amber-200 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-4xl">{baseDef.emoji}</span>
          <div>
            <div className="text-xs font-bold text-slate-500">当前行动回合</div>
            <div className="text-lg font-black text-slate-900 flex items-center gap-2">
              <span>{baseDef.zhName}</span>
              <span
                className="text-xs px-2 py-0.5 rounded-full text-white"
                style={{ backgroundColor: activePlayer?.color }}
              >
                {activePlayer?.name}
              </span>
            </div>
          </div>
        </div>
        <div className="text-xs bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 max-w-md">
          <span className="font-bold text-amber-800">
            【{effDef.zhPowerName}】
          </span>
          <span className="text-slate-700">{effDef.description}</span>
        </div>
      </div>

      {isMyTurn && view.turn.subPhase === 'AWAIT_ROLL' ? (
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onSendIntent({ type: 'ROLL_DICE' })}
            className="flex-1 min-w-[180px] py-3.5 px-6 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-black text-base shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Dices className="w-5 h-5" /> 掷骰子前进！
          </button>

          {effPower === 'legs' && (
            <button
              type="button"
              onClick={() => onSendIntent({ type: 'USE_LEGS_MOVE' })}
              className="py-3.5 px-5 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm shadow cursor-pointer"
            >
              🦵 放弃掷骰，稳定走 5 格
            </button>
          )}

          {effPower === 'flip_flop' && (
            <button
              type="button"
              onClick={() => onSendIntent({ type: 'USE_FLIP_FLOP' })}
              className="py-3.5 px-5 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-sm shadow cursor-pointer"
            >
              🩴 放弃掷骰，与他人换位
            </button>
          )}
        </div>
      ) : (
        <div className="text-center py-3 rounded-2xl bg-slate-50 text-slate-600 text-sm font-bold border border-slate-200">
          等待 {activePlayer?.name} 操作...
        </div>
      )}
    </div>
  );
};

interface PromptPanelProps {
  view: ClientGameView;
  prompt: PendingPrompt;
  isMine: boolean;
  isHostOrLocal: boolean;
  onSendIntent: (intent: GameIntent) => void;
}

const PromptPanel: React.FC<PromptPanelProps> = ({
  view,
  prompt,
  isMine,
  isHostOrLocal,
  onSendIntent,
}) => {
  const targetPlayer = view.players.find((p) => p.id === prompt.playerId);
  const respond = (choice: unknown) =>
    onSendIntent({ type: 'RESOLVE_PROMPT', promptId: prompt.id, choice });

  const racerLabel = (entryId: string) => {
    const r = view.activeRacers.find((x) => x.entryId === entryId);
    if (!r) return entryId;
    const pl = view.players.find((p) => p.id === r.playerId);
    return `${RACERS[r.baseRacerId].emoji} ${RACERS[r.baseRacerId].zhName} (${pl?.name}) · 第${r.position}格`;
  };

  return (
    <div className="bg-amber-50 rounded-3xl border-2 border-amber-400 shadow-md p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-black text-amber-900">
          ⚡ 技能交互请求 · 等待 <span className="underline">{targetPlayer?.name}</span> 决定
        </div>
        {isHostOrLocal && !isMine && (
          <button
            type="button"
            onClick={() => onSendIntent({ type: 'FORCE_SKIP_PROMPT' })}
            className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" /> 房主强制跳过
          </button>
        )}
      </div>

      {!isMine ? (
        <div className="text-sm text-amber-800 font-semibold py-2">
          正在等待 {targetPlayer?.name} 处理技能弹窗（{prompt.type}）...
        </div>
      ) : (
        <div className="space-y-3">
          {prompt.type === 'EGG_PICK' && (
            <>
              <div className="text-xs font-bold text-slate-700">🥚 神秘蛋破壳啦！从抽到的 3 位角色中选择 1 位化身出战：</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {prompt.options.map((rid) => (
                  <RacerCard key={rid} racerId={rid} onClick={() => respond(rid)} />
                ))}
              </div>
            </>
          )}

          {prompt.type === 'TWIN_PICK' && (
            <>
              <div className="text-xs font-bold text-slate-700">👯 双胞胎可选择复刻此前任意一位冠军的技能：</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {prompt.options.map((rid) => (
                  <RacerCard key={rid} racerId={rid} onClick={() => respond(rid)} />
                ))}
              </div>
            </>
          )}

          {prompt.type === 'MASTERMIND_PREDICT' && (
            <>
              <div className="text-xs font-bold text-slate-700">
                🕵️ 幕后主使秘密预言：你认为谁会赢得本场第 1 名？（猜中后他夺冠时你直接拿第 2 名！）
              </div>
              <div className="flex flex-wrap gap-2">
                {prompt.candidates.map((eid) => (
                  <button
                    key={eid}
                    type="button"
                    onClick={() => respond(eid)}
                    className="px-3.5 py-2 rounded-xl bg-white border-2 border-amber-300 hover:border-amber-500 text-xs font-bold cursor-pointer"
                  >
                    {racerLabel(eid)}
                  </button>
                ))}
              </div>
            </>
          )}

          {prompt.type === 'GENIUS_PREDICT' && (
            <>
              <div className="text-xs font-bold text-slate-700">
                🧠 天才神机妙算：预测这次主移动骰子点数（猜中则本回合后再行动 1 次）：
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => respond(n)}
                    className="p-1 rounded-xl bg-white border-2 border-purple-200 hover:border-purple-600 hover:-translate-y-0.5 transition cursor-pointer"
                    title={`预测 ${n} 点`}
                  >
                    <DiceFace value={n} size="sm" variant="cream" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => respond(null)}
                  className="px-3 py-2 rounded-xl bg-slate-200 text-xs font-bold cursor-pointer"
                >
                  跳过预测
                </button>
              </div>
            </>
          )}

          {prompt.type === 'CHEERLEADER_ASK' && (
            <>
              <div className="text-xs font-bold text-slate-700">
                📣 是否发动【加油打气】？令当前最后一名（{prompt.lastPlaceEntryIds.map(racerLabel).join('、')}）前进 2 格，然后你前进 1 格。
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => respond(true)}
                  className="px-4 py-2 rounded-xl bg-amber-500 text-white font-bold text-xs cursor-pointer"
                >
                  发动加油！
                </button>
                <button
                  type="button"
                  onClick={() => respond(false)}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  不发动
                </button>
              </div>
            </>
          )}

          {(prompt.type === 'HYPNOTIST_PICK' || prompt.type === 'FLIP_FLOP_PICK') && (
            <>
              <div className="text-xs font-bold text-slate-700">
                {prompt.type === 'HYPNOTIST_PICK'
                  ? '🌀 催眠召唤：选择一名选手直接传送到你的格子（或跳过）：'
                  : '🩴 时空换位：选择一名选手与你互换位置：'}
              </div>
              <div className="flex flex-wrap gap-2">
                {prompt.targets.map((eid) => (
                  <button
                    key={eid}
                    type="button"
                    onClick={() => respond(eid)}
                    className="px-3.5 py-2 rounded-xl bg-white border-2 border-amber-300 hover:border-amber-500 text-xs font-bold cursor-pointer"
                  >
                    {racerLabel(eid)}
                  </button>
                ))}
                {prompt.type === 'HYPNOTIST_PICK' && (
                  <button
                    type="button"
                    onClick={() => respond(null)}
                    className="px-3.5 py-2 rounded-xl bg-slate-200 text-xs font-bold cursor-pointer"
                  >
                    跳过不传送
                  </button>
                )}
              </div>
            </>
          )}

          {prompt.type === 'THIRD_WHEEL_PICK' && (
            <>
              <div className="text-xs font-bold text-slate-700">
                🚲 强势插足：可传送到任意恰好有 2 名选手的格子：
              </div>
              <div className="flex flex-wrap gap-2">
                {prompt.spaces.map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => respond(sp)}
                    className="px-3.5 py-2 rounded-xl bg-white border-2 border-amber-300 hover:border-amber-500 text-xs font-bold cursor-pointer"
                  >
                    传送到第 {sp} 格
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => respond(null)}
                  className="px-3.5 py-2 rounded-xl bg-slate-200 text-xs font-bold cursor-pointer"
                >
                  留在原地
                </button>
              </div>
            </>
          )}

          {prompt.type === 'POST_ROLL_DECISION' && (
            <>
              <div className="flex items-center gap-3 text-sm font-bold text-slate-800">
                <DiceFace
                  value={prompt.dieRoll}
                  size="md"
                  variant={prompt.dieRoll === 6 ? 'amber' : prompt.dieRoll === 1 ? 'rose' : 'cream'}
                />
                <span>
                  当前掷出点数：<span className="text-2xl font-black text-amber-600 mx-1">{prompt.dieRoll}</span>
                  ，请选择如何处理：
                </span>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => respond('ACCEPT')}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer"
                >
                  ✅ 确认使用 {prompt.dieRoll} 点前进
                </button>
                {prompt.canReroll && (
                  <button
                    type="button"
                    onClick={() => respond('REROLL')}
                    className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs cursor-pointer"
                  >
                    🎲 重掷一次！
                  </button>
                )}
                {prompt.canAlchemist && (
                  <button
                    type="button"
                    onClick={() => respond('ALCHEMIST')}
                    className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs cursor-pointer"
                  >
                    ⚗️ 点石成步（改为走 4 格）
                  </button>
                )}
                {prompt.canRocketDouble && (
                  <button
                    type="button"
                    onClick={() => respond('ROCKET_DOUBLE')}
                    className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer"
                  >
                    🚀 超载翻倍（走 {prompt.dieRoll * 2} 格但之后摔倒）
                  </button>
                )}
              </div>
            </>
          )}

          {prompt.type === 'SUCKERFISH_FOLLOW' && (
            <>
              <div className="text-xs font-bold text-slate-700">
                🐟 吸附搭车！同格的 {racerLabel(prompt.leaderEntryId)} 刚离开并移动到了第 {prompt.targetSpace} 格，要吸住跟着一起过去吗？
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => respond(true)}
                  className="px-4 py-2 rounded-xl bg-sky-600 text-white font-bold text-xs cursor-pointer"
                >
                  🐟 跟着搭车过去！
                </button>
                <button
                  type="button"
                  onClick={() => respond(false)}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  不了，留在原地
                </button>
              </div>
            </>
          )}

          {prompt.type === 'COPYCAT_TIE_PICK' && (
            <>
              <div className="text-xs font-bold text-slate-700">🐱 多人并列第一，请选择复制哪位领跑者的技能：</div>
              <div className="flex flex-wrap gap-2">
                {prompt.candidates.map((c) => (
                  <button
                    key={c.entryId}
                    type="button"
                    onClick={() => respond(c.entryId)}
                    className="px-3.5 py-2 rounded-xl bg-white border-2 border-amber-300 text-xs font-bold cursor-pointer"
                  >
                    {RACERS[c.racerId].emoji} {RACERS[c.racerId].zhName}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
