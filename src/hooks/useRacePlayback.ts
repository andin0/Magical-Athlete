import { useCallback, useEffect, useRef, useState } from 'react';
import { RACERS, type RacerDefinition } from '../engine/racers';
import type { ActiveRacer, ClientGameView, LogEntry, RacerId } from '../engine/types';

export type OverlayStage = 'rolling' | 'landed' | 'showing' | 'exiting';

export interface DiceOverlayEvent {
  id: string;
  kind: 'dice';
  isReroll?: boolean;
  actorLabel: string;
  value: number;
  /** Actual spaces moved after modifiers (e.g. Blimp +3 / -1, Hare +2, Gunk -1, Coach +1) */
  actualSteps?: number;
  /** Modifier formula label (e.g. "1 + 3 = 4") */
  modifierFormula?: string;
}

export interface DuelOverlayEvent {
  id: string;
  kind: 'duel';
  actorLabel: string;
  value: number;
  opponentLabel: string;
  opponentValue: number;
}

export interface PowerOverlayEvent {
  id: string;
  kind: 'power';
  racerId: RacerId;
  category: RacerDefinition['category'];
  actorEmoji: string;
  actorName: string;
  actorPlayerName: string;
  actorColor: string;
  isMine: boolean;
  powerName: string;
  description: string;
  detailMessage: string;
  durationMs: number;
  badgeLabel?: string;
}

export type ActiveOverlay = DiceOverlayEvent | DuelOverlayEvent | PowerOverlayEvent;

export type PlaybackStep =
  | { kind: 'dice'; event: DiceOverlayEvent }
  | { kind: 'duel'; event: DuelOverlayEvent }
  | {
      kind: 'power';
      event: PowerOverlayEvent;
      /** Visual state mutation applied ONLY AFTER this popup finishes closing */
      effectAfter?: {
        setTripped?: { entryId: string; value: boolean };
        setEliminated?: { entryId: string; value: boolean };
        setFinishedRank?: { entryId: string; value: number };
      };
    }
  | { kind: 'move'; id: string; entryId: string; to: number; mode: 'hop' | 'warp' }
  | { kind: 'sync'; id: string };

/** Build lookup map from Chinese power name (inside 【...】) -> RacerDefinition */
const POWER_BY_ZH_NAME: Record<string, RacerDefinition> = {};
for (const def of Object.values(RACERS)) {
  POWER_BY_ZH_NAME[def.zhPowerName] = def;
}

/**
 * Powers that shouldn't display a popup card (pure movement modifiers / passive setup).
 * User specifically requested Leaptoad skip popup and just hop directly.
 */
const SILENT_POWER_IDS = new Set<RacerId>(['leaptoad']);

function isSkippedPowerLog(message: string): boolean {
  if (message.includes('赛前先拿 4 枚 1 分筹码')) return true;
  if (message.includes('孵化为西西弗斯，先拿')) return true;
  if (message.includes('暂无前场冠军可复制')) return true;
  if (message.includes('本场保住了') && message.includes('西西弗斯筹码')) return true;
  if (message.includes('已暗中写下本场冠军预测')) return true;
  if (message.includes('预测骰子点数为')) return true;
  return false;
}

function makeEntryLabel(r: ActiveRacer, view: ClientGameView): string {
  const player = view.players.find((p) => p.id === r.playerId);
  const def = RACERS[r.baseRacerId];
  return `${def.emoji} ${def.zhName}(${player?.name ?? '未知'})`;
}

function findRacerByLabel(
  text: string,
  labelMap: { label: string; racer: ActiveRacer }[],
  preferLast = false
): ActiveRacer | null {
  let best: ActiveRacer | null = null;
  let bestIdx = preferLast ? -1 : Number.POSITIVE_INFINITY;

  for (const item of labelMap) {
    const idx = preferLast ? text.lastIndexOf(item.label) : text.indexOf(item.label);
    if (idx === -1) continue;
    if (preferLast ? idx > bestIdx : idx < bestIdx) {
      bestIdx = idx;
      best = item.racer;
    }
  }
  return best;
}

function parseLogEntryToSteps(
  entry: LogEntry,
  view: ClientGameView,
  labelMap: { label: string; racer: ActiveRacer }[]
): PlaybackStep[] {
  const steps: PlaybackStep[] = [];

  // 1. Dice Roll
  if (entry.kind === 'roll') {
    const match = entry.message.match(/🎲\s*(.+?)\s*(重掷出了|掷出了)\s*(\d+)/);
    if (match) {
      const value = Number(match[3]);
      if (value >= 1 && value <= 6) {
        steps.push({
          kind: 'dice',
          event: {
            id: entry.id,
            kind: 'dice',
            isReroll: match[2] === '重掷出了',
            actorLabel: match[1].trim(),
            value,
          },
        });
      }
    }
    return steps;
  }

  // 2. Normal Movement Logs (step-by-step hop)
  if (entry.kind === 'info') {
    const fwd = entry.message.match(/前进到第\s*(\d+)\s*格/);
    if (fwd) {
      const racer = findRacerByLabel(entry.message, labelMap, false);
      if (racer) {
        steps.push({
          kind: 'move',
          id: `${entry.id}-mv`,
          entryId: racer.entryId,
          to: Number(fwd[1]),
          mode: 'hop',
        });
      }
      return steps;
    }
    const back = entry.message.match(/后退了\s*\d+\s*格（当前第\s*(\d+)\s*格）/);
    if (back) {
      const racer = findRacerByLabel(entry.message, labelMap, false);
      if (racer) {
        steps.push({
          kind: 'move',
          id: `${entry.id}-mv`,
          entryId: racer.entryId,
          to: Number(back[1]),
          mode: 'hop',
        });
      }
      return steps;
    }
    if (entry.message.includes('摔倒站起')) {
      const racer = findRacerByLabel(entry.message, labelMap, false);
      const player = racer ? view.players.find((p) => p.id === racer.playerId) : null;
      const baseDef = racer ? RACERS[racer.baseRacerId] : null;
      steps.push({
        kind: 'power',
        event: {
          id: `${entry.id}-stand`,
          kind: 'power',
          racerId: racer?.baseRacerId ?? 'banana',
          category: 'meta',
          actorEmoji: baseDef?.emoji ?? '🩹',
          actorName: baseDef?.zhName ?? '选手',
          actorPlayerName: player?.name ?? '赛场',
          actorColor: player?.color ?? '#059669',
          isMine: Boolean(player && player.id === view.myPlayerId),
          powerName: '摔倒站起',
          description: '从摔倒状态恢复站起，本回合跳过主移动！',
          detailMessage: entry.message,
          durationMs: 2100,
          badgeLabel: '🩹 状态结算 · 起立',
        },
        effectAfter: racer ? { setTripped: { entryId: racer.entryId, value: false } } : undefined,
      });
      return steps;
    }
    return steps;
  }

  // 2b. Track Special Space Effects (trip / star / arrow) -> sequential popup!
  if (entry.kind === 'track') {
    const actor = findRacerByLabel(entry.message, labelMap, false);
    const player = actor ? view.players.find((p) => p.id === actor.playerId) : null;
    const baseDef = actor ? RACERS[actor.baseRacerId] : null;

    if (entry.message.includes('绊倒岩石')) {
      steps.push({
        kind: 'power',
        event: {
          id: entry.id,
          kind: 'power',
          racerId: actor?.baseRacerId ?? 'banana',
          category: 'disrupt',
          actorEmoji: baseDef?.emoji ?? '🪨',
          actorName: baseDef?.zhName ?? '赛道机关',
          actorPlayerName: player?.name ?? '赛道',
          actorColor: player?.color ?? '#e11d48',
          isMine: Boolean(player && player.id === view.myPlayerId),
          powerName: 'TRIP! 摔倒',
          description: '停在绊倒格的选手会摔倒，跳过下一次主移动！',
          detailMessage: entry.message,
          durationMs: 2100,
          badgeLabel: '🪨 赛道机关',
        },
        effectAfter: actor ? { setTripped: { entryId: actor.entryId, value: true } } : undefined,
      });
    } else if (entry.message.includes('星星格')) {
      steps.push({
        kind: 'power',
        event: {
          id: entry.id,
          kind: 'power',
          racerId: actor?.baseRacerId ?? 'lovable_loser',
          category: 'chaos',
          actorEmoji: baseDef?.emoji ?? '⭐',
          actorName: baseDef?.zhName ?? '赛道机关',
          actorPlayerName: player?.name ?? '赛道',
          actorColor: player?.color ?? '#d97706',
          isMine: Boolean(player && player.id === view.myPlayerId),
          powerName: '星星奖励 +1分',
          description: '停在星星格可获得 1 枚 1 分铜筹码，计入最终总分！',
          detailMessage: entry.message,
          durationMs: 2100,
          badgeLabel: '⭐ 赛道机关',
        },
      });
    } else if (entry.message.includes('箭头格')) {
      const arrowMatch = entry.message.match(/（([+-]\d+)）/);
      const delta = arrowMatch ? Number(arrowMatch[1]) : 0;
      const isFwd = delta >= 0;
      const absDelta = Math.abs(delta);
      steps.push({
        kind: 'power',
        event: {
          id: entry.id,
          kind: 'power',
          racerId: actor?.baseRacerId ?? 'blimp',
          category: isFwd ? 'speed' : 'disrupt',
          actorEmoji: baseDef?.emoji ?? (isFwd ? '➡️' : '⬅️'),
          actorName: baseDef?.zhName ?? '赛道机关',
          actorPlayerName: player?.name ?? '赛道',
          actorColor: player?.color ?? (isFwd ? '#059669' : '#dc2626'),
          isMine: Boolean(player && player.id === view.myPlayerId),
          powerName: isFwd ? `前进 ${absDelta} 格` : `后退 ${absDelta} 格`,
          description: isFwd
            ? `踩中前进箭头格，立即强制前进 ${absDelta} 格！`
            : `踩中后退箭头格，立即强制后退 ${absDelta} 格！`,
          detailMessage: entry.message,
          durationMs: 2100,
          badgeLabel: isFwd ? '➡️ 赛道机关' : '⬅️ 赛道机关',
        },
      });
    }
    return steps;
  }

  // 3. Power Logs (duel / skill popups / warp follow-ups)
  if (entry.kind === 'power') {
    // 3a. Duelist clash -> animated dual dice
    if (entry.message.includes('发起决斗')) {
      const match = entry.message.match(
        /发起决斗！\s*(.+?)\s*掷出\s*(\d+)\s*vs\s*(.+?)\s*掷出\s*(\d+)/
      );
      if (match) {
        const v1 = Number(match[2]);
        const v2 = Number(match[4]);
        if (v1 >= 1 && v1 <= 6 && v2 >= 1 && v2 <= 6) {
          steps.push({
            kind: 'duel',
            event: {
              id: entry.id,
              kind: 'duel',
              actorLabel: match[1].trim(),
              value: v1,
              opponentLabel: match[3].trim(),
              opponentValue: v2,
            },
          });
          return steps;
        }
      }
    }

    if (isSkippedPowerLog(entry.message)) {
      return steps;
    }

    // Identify power definition from 【zhPowerName】 or special wording
    const powerNameMatch = entry.message.match(/【([^】]+)】/);
    let matchedDef: RacerDefinition | null = powerNameMatch
      ? POWER_BY_ZH_NAME[powerNameMatch[1]] ?? null
      : null;

    if (!matchedDef) {
      if (entry.message.includes('破壳孵化成了')) matchedDef = RACERS.egg;
      else if (entry.message.includes('选择复刻前冠军')) matchedDef = RACERS.twin;
      else if (entry.message.includes('猜中了点数') || entry.message.includes('获得额外回合')) {
        matchedDef = RACERS.genius;
      } else if (entry.message.includes('借机前进 1 格')) {
        matchedDef = RACERS.inchworm;
      }
    }

    // Identify the racer who owns/triggered this power
    let actor: ActiveRacer | null = null;
    if (powerNameMatch) {
      const idx = entry.message.indexOf(`【${powerNameMatch[1]}】`);
      const before = entry.message.slice(0, idx);
      // Prefer the racer label immediately preceding "发动【" / "触发【" / "的【"
      actor = findRacerByLabel(before, labelMap, true);
    }
    if (!actor) {
      actor = findRacerByLabel(entry.message, labelMap, false);
    }
    if (!actor && matchedDef) {
      actor =
        view.activeRacers.find(
          (r) => r.effectiveRacerId === matchedDef!.id || r.copiedRacerId === matchedDef!.id
        ) ?? null;
    }

    // Push power popup if not filtered out (e.g. skip Leaptoad!)
    if (matchedDef && !SILENT_POWER_IDS.has(matchedDef.id)) {
      const player = actor ? view.players.find((p) => p.id === actor!.playerId) : null;
      const baseDef = actor ? RACERS[actor.baseRacerId] : matchedDef;

      let effectAfter: Extract<PlaybackStep, { kind: 'power' }>['effectAfter'];
      if (entry.message.includes('吃出本场比赛')) {
        const victimMatch = entry.message.match(/把\s*(.+?)\s*吃出本场比赛/);
        const victim = victimMatch ? findRacerByLabel(victimMatch[1], labelMap, false) : null;
        if (victim) effectAfter = { setEliminated: { entryId: victim.entryId, value: true } };
      } else if (entry.message.includes('直接夺得第 2 名') && actor) {
        effectAfter = { setFinishedRank: { entryId: actor.entryId, value: 2 } };
      }

      steps.push({
        kind: 'power',
        event: {
          id: entry.id,
          kind: 'power',
          racerId: matchedDef.id,
          category: matchedDef.category,
          actorEmoji: baseDef.emoji,
          actorName: baseDef.zhName,
          actorPlayerName: player?.name ?? '赛场',
          actorColor: player?.color ?? '#475569',
          isMine: Boolean(player && player.id === view.myPlayerId),
          powerName: matchedDef.zhPowerName,
          description: matchedDef.description,
          detailMessage: entry.message,
          durationMs: 2100,
        },
        effectAfter,
      });
    }

    // Also emit explicit "摔倒" status popup for skill-caused trips (Banana / Baba Yaga / Rocket Scientist)
    const bananaVictimMatch = entry.message.match(/超越它的\s*(.+?)\s*摔倒了/);
    const babaVictimMatch = entry.message.match(/【鸡脚小屋】绊倒了\s*(.+?)！/);
    const rocketTrip = entry.message.includes('之后将摔倒');
    if (bananaVictimMatch || babaVictimMatch || rocketTrip) {
      const victim = bananaVictimMatch
        ? findRacerByLabel(bananaVictimMatch[1], labelMap, false)
        : babaVictimMatch
        ? findRacerByLabel(babaVictimMatch[1], labelMap, false)
        : actor;
      const victimPlayer = victim ? view.players.find((p) => p.id === victim.playerId) : null;
      const victimDef = victim ? RACERS[victim.baseRacerId] : null;
      steps.push({
        kind: 'power',
        event: {
          id: `${entry.id}-trip`,
          kind: 'power',
          racerId: victim?.baseRacerId ?? 'banana',
          category: 'disrupt',
          actorEmoji: victimDef?.emoji ?? '🤕',
          actorName: victimDef?.zhName ?? '选手',
          actorPlayerName: victimPlayer?.name ?? '赛场',
          actorColor: victimPlayer?.color ?? '#e11d48',
          isMine: Boolean(victimPlayer && victimPlayer.id === view.myPlayerId),
          powerName: '摔倒！',
          description: '进入摔倒状态，下回合站起并跳过主移动！',
          detailMessage: `${victimDef?.emoji ?? '🤕'} ${victimDef?.zhName ?? '该选手'}${
            victimPlayer ? `(${victimPlayer.name})` : ''
          } 摔倒了！`,
          durationMs: 2100,
          badgeLabel: '🤕 状态结算 · 摔倒',
        },
        effectAfter: victim ? { setTripped: { entryId: victim.entryId, value: true } } : undefined,
      });
    }

    // Append visual warp / push / swap movements for power logs that don't emit separate info logs
    if (entry.message.includes('滚回起点') && actor) {
      steps.push({
        kind: 'move',
        id: `${entry.id}-warp`,
        entryId: actor.entryId,
        to: 0,
        mode: 'warp',
      });
    } else if (entry.message.includes('挤回第')) {
      const pushMatch = entry.message.match(/将\s*(.+?)\s*挤回第\s*(\d+)\s*格/);
      if (pushMatch) {
        const victim = findRacerByLabel(pushMatch[1], labelMap, false);
        if (victim) {
          steps.push({
            kind: 'move',
            id: `${entry.id}-push`,
            entryId: victim.entryId,
            to: Number(pushMatch[2]),
            mode: 'hop',
          });
        }
      }
    } else if (entry.message.includes('传送到第')) {
      const warpMatch = entry.message.match(/将\s*(.+?)\s*传送到第\s*(\d+)\s*格/);
      if (warpMatch) {
        const target = findRacerByLabel(warpMatch[1], labelMap, false);
        if (target) {
          steps.push({
            kind: 'move',
            id: `${entry.id}-warp`,
            entryId: target.entryId,
            to: Number(warpMatch[2]),
            mode: 'warp',
          });
        }
      } else if (actor) {
        const selfWarp = entry.message.match(/传送到第\s*(\d+)\s*格/);
        if (selfWarp) {
          steps.push({
            kind: 'move',
            id: `${entry.id}-warp`,
            entryId: actor.entryId,
            to: Number(selfWarp[1]),
            mode: 'warp',
          });
        }
      }
    } else if (entry.message.includes('紧跟着') && actor) {
      const sfMatch = entry.message.match(/移动到第\s*(\d+)\s*格/);
      if (sfMatch) {
        steps.push({
          kind: 'move',
          id: `${entry.id}-warp`,
          entryId: actor.entryId,
          to: Number(sfMatch[1]),
          mode: 'warp',
        });
      }
    } else if (entry.message.includes('互换位置') && actor) {
      const swapMatch = entry.message.match(/与\s*(.+?)\s*互换位置（(\d+)\s*⇄\s*(\d+)）/);
      if (swapMatch) {
        const other = findRacerByLabel(swapMatch[1], labelMap, false);
        const posA = Number(swapMatch[2]);
        const posB = Number(swapMatch[3]);
        steps.push({
          kind: 'move',
          id: `${entry.id}-swapA`,
          entryId: actor.entryId,
          to: posB,
          mode: 'warp',
        });
        if (other) {
          steps.push({
            kind: 'move',
            id: `${entry.id}-swapB`,
            entryId: other.entryId,
            to: posA,
            mode: 'warp',
          });
        }
      }
    }
  }

  return steps;
}

export function parsePlaybackBatch(
  entries: LogEntry[],
  view: ClientGameView
): PlaybackStep[] {
  const labelMap = view.activeRacers.map((r) => ({
    label: makeEntryLabel(r, view),
    racer: r,
  }));
  const steps: PlaybackStep[] = [];
  let lastDiceStep: { kind: 'dice'; event: DiceOverlayEvent } | null = null;

  for (const entry of entries) {
    // Attach actual movement modifier (e.g. Blimp +3/-1, Hare +2, Gunk -1, Coach +1) to preceding dice roll
    if (entry.kind === 'info' && entry.message.includes('主移动修正') && lastDiceStep) {
      const modMatch = entry.message.match(
        /基础\s*(\d+)\s*([+-]\s*\d+)\s*=\s*实际移动\s*(\d+)\s*格/
      );
      if (modMatch) {
        const base = Number(modMatch[1]);
        const deltaText = modMatch[2].replace(/\s+/g, ' ');
        const actual = Number(modMatch[3]);
        lastDiceStep.event.actualSteps = actual;
        lastDiceStep.event.modifierFormula = `${base} ${deltaText} = ${actual}`;
      }
      continue;
    }

    const parsed = parseLogEntryToSteps(entry, view, labelMap);
    for (const s of parsed) {
      if (s.kind === 'dice') {
        lastDiceStep = s;
      } else if (s.kind === 'duel') {
        lastDiceStep = null;
      }
      steps.push(s);
    }
  }
  return steps;
}

function buildAuthoritativePositions(view: ClientGameView): Record<string, number> {
  const map: Record<string, number> = {};
  for (const r of view.activeRacers) {
    map[r.entryId] = r.position;
  }
  return map;
}

function buildAuthoritativeFlags(view: ClientGameView) {
  const tripped: Record<string, boolean> = {};
  const eliminated: Record<string, boolean> = {};
  const finishedRank: Record<string, number | null> = {};
  for (const r of view.activeRacers) {
    tripped[r.entryId] = r.tripped;
    eliminated[r.entryId] = r.eliminated;
    finishedRank[r.entryId] = r.finishedRank;
  }
  return {
    tripped,
    eliminated,
    finishedRank,
    activeEntryId: view.turn?.activeEntryId ?? null,
  };
}

export interface RacePlaybackState {
  activeOverlay: ActiveOverlay | null;
  overlayStage: OverlayStage;
  diceDisplayValue: number;
  diceOpponentValue: number;
  displayPositions: Record<string, number>;
  displayTripped: Record<string, boolean>;
  displayEliminated: Record<string, boolean>;
  displayFinishedRank: Record<string, number | null>;
  displayActiveEntryId: string | null;
  isPlaying: boolean;
  hoppingEntryId: string | null;
  hopTick: number;
  dismissCurrentOverlay: () => void;
}

export function useRacePlayback(view: ClientGameView | null): RacePlaybackState {
  const seenLogIdsRef = useRef<Set<string> | null>(null);
  const queueRef = useRef<PlaybackStep[]>([]);
  const runningRef = useRef<boolean>(false);
  const activeEffectRef = useRef<Extract<PlaybackStep, { kind: 'power' }>['effectAfter']>(undefined);
  const timersRef = useRef<number[]>([]);
  const latestViewRef = useRef<ClientGameView | null>(view);
  const displayPositionsRef = useRef<Record<string, number>>({});
  const displayTrippedRef = useRef<Record<string, boolean>>({});
  const displayEliminatedRef = useRef<Record<string, boolean>>({});
  const displayFinishedRankRef = useRef<Record<string, number | null>>({});
  const lastRaceKeyRef = useRef<string>('');

  const [activeOverlay, setActiveOverlay] = useState<ActiveOverlay | null>(null);
  const [overlayStage, setOverlayStage] = useState<OverlayStage>('showing');
  const [diceDisplayValue, setDiceDisplayValue] = useState<number>(1);
  const [diceOpponentValue, setDiceOpponentValue] = useState<number>(1);
  const [displayPositions, setDisplayPositions] = useState<Record<string, number>>({});
  const [displayTripped, setDisplayTripped] = useState<Record<string, boolean>>({});
  const [displayEliminated, setDisplayEliminated] = useState<Record<string, boolean>>({});
  const [displayFinishedRank, setDisplayFinishedRank] = useState<Record<string, number | null>>({});
  const [displayActiveEntryId, setDisplayActiveEntryId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [hoppingEntryId, setHoppingEntryId] = useState<string | null>(null);
  const [hopTick, setHopTick] = useState<number>(0);

  latestViewRef.current = view;

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  }, []);

  const setPositionsSync = useCallback((next: Record<string, number>) => {
    displayPositionsRef.current = next;
    setDisplayPositions(next);
  }, []);

  const syncAllAuthoritative = useCallback((v: ClientGameView | null) => {
    if (!v) {
      displayPositionsRef.current = {};
      displayTrippedRef.current = {};
      displayEliminatedRef.current = {};
      displayFinishedRankRef.current = {};
      setDisplayPositions({});
      setDisplayTripped({});
      setDisplayEliminated({});
      setDisplayFinishedRank({});
      setDisplayActiveEntryId(null);
      return;
    }
    const pos = buildAuthoritativePositions(v);
    const flags = buildAuthoritativeFlags(v);
    displayPositionsRef.current = pos;
    displayTrippedRef.current = flags.tripped;
    displayEliminatedRef.current = flags.eliminated;
    displayFinishedRankRef.current = flags.finishedRank;
    setDisplayPositions(pos);
    setDisplayTripped(flags.tripped);
    setDisplayEliminated(flags.eliminated);
    setDisplayFinishedRank(flags.finishedRank);
    setDisplayActiveEntryId(flags.activeEntryId);
  }, []);

  const applyPendingEffect = useCallback(() => {
    const eff = activeEffectRef.current;
    activeEffectRef.current = undefined;
    if (!eff) return;
    if (eff.setTripped) {
      const next = { ...displayTrippedRef.current, [eff.setTripped.entryId]: eff.setTripped.value };
      displayTrippedRef.current = next;
      setDisplayTripped(next);
    }
    if (eff.setEliminated) {
      const next = {
        ...displayEliminatedRef.current,
        [eff.setEliminated.entryId]: eff.setEliminated.value,
      };
      displayEliminatedRef.current = next;
      setDisplayEliminated(next);
    }
    if (eff.setFinishedRank) {
      const next = {
        ...displayFinishedRankRef.current,
        [eff.setFinishedRank.entryId]: eff.setFinishedRank.value,
      };
      displayFinishedRankRef.current = next;
      setDisplayFinishedRank(next);
    }
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const t = window.setTimeout(fn, ms);
    timersRef.current.push(t);
  }, []);

  const runNextStep = useCallback(() => {
    const step = queueRef.current.shift();
    if (!step) {
      runningRef.current = false;
      activeEffectRef.current = undefined;
      setIsPlaying(false);
      setActiveOverlay(null);
      setHoppingEntryId(null);
      syncAllAuthoritative(latestViewRef.current);
      return;
    }

    runningRef.current = true;
    setIsPlaying(true);
    clearTimers();

    if (step.kind === 'sync') {
      syncAllAuthoritative(latestViewRef.current);
      setHoppingEntryId(null);
      schedule(runNextStep, 40);
      return;
    }

    if (step.kind === 'dice' || step.kind === 'duel') {
      const ev = step.event;
      activeEffectRef.current = undefined;
      setHoppingEntryId(null);
      setActiveOverlay(ev);
      setOverlayStage('rolling');
      setDiceDisplayValue(((ev.value + 2) % 6) + 1);
      if (ev.kind === 'duel') {
        setDiceOpponentValue(((ev.opponentValue + 3) % 6) + 1);
      }

      const cycleSteps = [0, 75, 150, 230, 315, 405, 500, 600];
      cycleSteps.forEach((delay, idx) => {
        schedule(() => {
          setDiceDisplayValue((prev) => 1 + ((Math.floor(Math.random() * 5) + prev) % 6));
          if (ev.kind === 'duel') {
            setDiceOpponentValue(
              (prev) => 1 + ((Math.floor(Math.random() * 5) + prev + idx) % 6)
            );
          }
        }, delay);
      });

      const hasMore = queueRef.current.some((s) => s.kind !== 'sync');
      const holdUntil = hasMore ? 1520 : 1760;

      schedule(() => {
        setDiceDisplayValue(ev.value);
        if (ev.kind === 'duel') setDiceOpponentValue(ev.opponentValue);
        setOverlayStage('landed');
      }, 700);

      schedule(() => {
        setOverlayStage('exiting');
      }, holdUntil);

      schedule(() => {
        setActiveOverlay(null);
        runNextStep();
      }, holdUntil + 220);
      return;
    }

    if (step.kind === 'power') {
      const hasMore = queueRef.current.some(
        (s) => s.kind === 'power' || s.kind === 'dice' || s.kind === 'duel'
      );
      const showMs = hasMore ? 1840 : step.event.durationMs;
      activeEffectRef.current = step.effectAfter;
      setHoppingEntryId(null);
      setActiveOverlay({ ...step.event, durationMs: showMs });
      setOverlayStage('showing');

      schedule(() => {
        setOverlayStage('exiting');
      }, showMs);

      schedule(() => {
        setActiveOverlay(null);
        applyPendingEffect();
        runNextStep();
      }, showMs + 220);
      return;
    }

    if (step.kind === 'move') {
      activeEffectRef.current = undefined;
      setActiveOverlay(null);
      const startPos =
        displayPositionsRef.current[step.entryId] ??
        latestViewRef.current?.activeRacers.find((r) => r.entryId === step.entryId)?.position ??
        step.to;
      const targetPos = step.to;
      const distance = Math.abs(targetPos - startPos);

      if (distance === 0) {
        runNextStep();
        return;
      }

      // Teleport skills (Third Wheel, Hypnotist, Suckerfish, Flip Flop, Sisyphus):
      // jump straight to destination without passing through intermediate tiles!
      if (step.mode === 'warp') {
        const updated = { ...displayPositionsRef.current, [step.entryId]: targetPos };
        setPositionsSync(updated);
        setHoppingEntryId(step.entryId);
        setHopTick((t) => t + 1);
        const realRacer = latestViewRef.current?.activeRacers.find(
          (r) => r.entryId === step.entryId
        );
        if (realRacer && realRacer.finishedRank !== null && targetPos >= realRacer.position) {
          const nextRanks = {
            ...displayFinishedRankRef.current,
            [step.entryId]: realRacer.finishedRank,
          };
          displayFinishedRankRef.current = nextRanks;
          setDisplayFinishedRank(nextRanks);
        }
        schedule(() => {
          setHoppingEntryId(null);
          runNextStep();
        }, 360);
        return;
      }

      const direction = targetPos > startPos ? 1 : -1;
      const stepMs = distance > 8 ? 140 : 215;

      const hopOne = (current: number) => {
        const nextPos = current + direction;
        const updated = { ...displayPositionsRef.current, [step.entryId]: nextPos };
        setPositionsSync(updated);
        setHoppingEntryId(step.entryId);
        setHopTick((t) => t + 1);

        if (nextPos === targetPos) {
          // If this racer just reached the finish line, reveal their finished rank right as they land!
          const realRacer = latestViewRef.current?.activeRacers.find(
            (r) => r.entryId === step.entryId
          );
          if (realRacer && realRacer.finishedRank !== null && nextPos >= realRacer.position) {
            const nextRanks = {
              ...displayFinishedRankRef.current,
              [step.entryId]: realRacer.finishedRank,
            };
            displayFinishedRankRef.current = nextRanks;
            setDisplayFinishedRank(nextRanks);
          }
          schedule(() => {
            setHoppingEntryId(null);
            runNextStep();
          }, stepMs + 90);
        } else {
          schedule(() => hopOne(nextPos), stepMs);
        }
      };

      hopOne(startPos);
    }
  }, [applyPendingEffect, clearTimers, schedule, setPositionsSync, syncAllAuthoritative]);

  const dismissCurrentOverlay = useCallback(() => {
    if (!activeOverlay) return;
    clearTimers();
    setActiveOverlay(null);
    // Apply tripped/eliminated/rank immediately upon dismissing the popup
    applyPendingEffect();
    runNextStep();
  }, [activeOverlay, applyPendingEffect, clearTimers, runNextStep]);

  // Reset cleanly on room/race change or leaving racing phases
  useEffect(() => {
    if (!view) {
      clearTimers();
      queueRef.current = [];
      runningRef.current = false;
      activeEffectRef.current = undefined;
      seenLogIdsRef.current = null;
      lastRaceKeyRef.current = '';
      setIsPlaying(false);
      setActiveOverlay(null);
      setHoppingEntryId(null);
      syncAllAuthoritative(null);
      return;
    }

    const raceKey = `${view.roomId}-${view.raceNumber}-${
      view.phase === 'DRAFT' || view.phase === 'BLIND_PICK' || view.phase === 'LOBBY'
        ? view.phase
        : 'BOARD'
    }`;

    if (lastRaceKeyRef.current !== raceKey) {
      lastRaceKeyRef.current = raceKey;
      clearTimers();
      queueRef.current = [];
      runningRef.current = false;
      activeEffectRef.current = undefined;
      seenLogIdsRef.current = new Set(view.logs.map((l) => l.id));
      setIsPlaying(false);
      setActiveOverlay(null);
      setHoppingEntryId(null);
      syncAllAuthoritative(view);
      return;
    }

    // First mount safeguard
    if (seenLogIdsRef.current === null) {
      seenLogIdsRef.current = new Set(view.logs.map((l) => l.id));
      syncAllAuthoritative(view);
      return;
    }

    const newEntries: LogEntry[] = [];
    for (const entry of view.logs) {
      if (seenLogIdsRef.current.has(entry.id)) continue;
      seenLogIdsRef.current.add(entry.id);
      newEntries.push(entry);
    }

    if (newEntries.length === 0) {
      if (!runningRef.current) {
        syncAllAuthoritative(view);
      }
      return;
    }

    const incomingSteps = parsePlaybackBatch(newEntries, view);

    if (incomingSteps.length === 0) {
      if (!runningRef.current) {
        syncAllAuthoritative(view);
      }
      return;
    }

    // Ensure final positions & status flags always converge cleanly with server state
    incomingSteps.push({ kind: 'sync', id: `sync-${Date.now()}` });

    // Prevent runaway backlog on reconnect bursts
    if (queueRef.current.length + incomingSteps.length > 36) {
      queueRef.current = incomingSteps.slice(-18);
    } else {
      queueRef.current.push(...incomingSteps);
    }

    if (!runningRef.current) {
      runNextStep();
    }
  }, [view, clearTimers, runNextStep, syncAllAuthoritative]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  return {
    activeOverlay,
    overlayStage,
    diceDisplayValue,
    diceOpponentValue,
    displayPositions,
    displayTripped,
    displayEliminated,
    displayFinishedRank,
    displayActiveEntryId,
    isPlaying,
    hoppingEntryId,
    hopTick,
    dismissCurrentOverlay,
  };
}
