import { RACERS, ALL_RACER_IDS } from './racers';
import { RACE_CHIP_VALUES, RACE_TRACK_SCHEDULE, TRACKS } from './tracks';
import type {
  ActiveRacer,
  ClientGameView,
  GameIntent,
  GameState,
  LogEntry,
  PendingPrompt,
  Player,
  RacerId,
  RaceHistoryRecord,
  SanitizedBlindPickStatus,
} from './types';

export type RngFn = () => number;

const PLAYER_COLORS = [
  '#ef4444', // red
  '#3b82f6', // blue
  '#10b981', // emerald
  '#f59e0b', // amber
  '#8b5cf6', // violet
  '#ec4899', // pink
];

let uidCounter = 1;
function nextId(prefix = 'id'): string {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter}`;
}

export function shuffle<T>(arr: readonly T[], rng: RngFn = Math.random): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function rollDie(rng: RngFn = Math.random): number {
  return Math.floor(rng() * 6) + 1;
}

export function getPlayerScore(player: Player): number {
  const gold = player.chips.gold.reduce((a, b) => a + b, 0);
  const silver = player.chips.silver.reduce((a, b) => a + b, 0);
  return gold + silver + player.chips.bronze1 + player.chips.bronze3 * 3;
}

export function createInitialState(roomId: string, hostPlayer: { id: string; name: string; clientToken: string }): GameState {
  return {
    roomId,
    phase: 'LOBBY',
    settings: {
      progressiveScoring: true,
      draftPoolBuffer: 4,
    },
    players: [
      {
        id: hostPlayer.id,
        name: hostPlayer.name,
        color: PLAYER_COLORS[0],
        isHost: true,
        connected: true,
        clientToken: hostPlayer.clientToken,
        roster: [],
        usedRacers: [],
        chips: { gold: [], silver: [], bronze1: 0, bronze3: 0 },
      },
    ],
    draftPool: [],
    unusedDeck: [],
    draftSequence: [],
    draftStep: 0,
    raceNumber: 0,
    trackSide: 'mild',
    blindPicks: {},
    activeRacers: [],
    turn: null,
    pendingPrompts: [],
    continuation: null,
    previousWinners: [],
    raceHistory: [],
    logs: [],
    powerTriggerDepth: 0,
  };
}

export function addOrReconnectPlayer(
  state: GameState,
  info: { id?: string; name: string; clientToken: string }
): { state: GameState; playerId: string; error?: string } {
  const next = cloneState(state);
  const existing = next.players.find((p) => p.clientToken === info.clientToken);
  if (existing) {
    existing.connected = true;
    if (info.name.trim()) existing.name = info.name.trim();
    addLog(next, 'system', `${existing.name} 已重新连接回到房间。`);
    return { state: next, playerId: existing.id };
  }

  if (next.phase !== 'LOBBY') {
    return { state, playerId: '', error: '游戏已经开始，无法加入新玩家。' };
  }
  if (next.players.length >= 6) {
    return { state, playerId: '', error: '房间人数已满（最多 6 人）。' };
  }

  const playerId = info.id ?? nextId('p');
  const color = PLAYER_COLORS[next.players.length % PLAYER_COLORS.length];
  next.players.push({
    id: playerId,
    name: info.name.trim() || `玩家 ${next.players.length + 1}`,
    color,
    isHost: false,
    connected: true,
    clientToken: info.clientToken,
    roster: [],
    usedRacers: [],
    chips: { gold: [], silver: [], bronze1: 0, bronze3: 0 },
  });
  addLog(next, 'system', `${next.players[next.players.length - 1].name} 加入了房间。`);
  return { state: next, playerId };
}

export function markPlayerDisconnected(state: GameState, playerId: string): GameState {
  const next = cloneState(state);
  const p = next.players.find((item) => item.id === playerId);
  if (p) {
    p.connected = false;
    addLog(next, 'system', `${p.name} 暂时断开了连接。`);
  }
  return next;
}

export function sanitizeStateForClient(state: GameState, viewerPlayerId: string | null): ClientGameView {
  const allPicked =
    state.players.length > 0 &&
    state.players.every((p) => {
      const needed = state.players.length === 2 ? 2 : 1;
      return (state.blindPicks[p.id]?.length ?? 0) === needed;
    });

  const blindPickStatus: SanitizedBlindPickStatus[] = state.players.map((p) => {
    const picks = state.blindPicks[p.id] ?? [];
    const needed = state.players.length === 2 ? 2 : 1;
    const hasPicked = picks.length === needed;
    const canSee = p.id === viewerPlayerId || allPicked || state.phase !== 'BLIND_PICK';
    return {
      playerId: p.id,
      hasPicked,
      racerIds: canSee && hasPicked ? picks : null,
    };
  });

  // Hide Mastermind secret prediction from other players
  const activeRacers = state.activeRacers.map((r) => {
    if (r.playerId !== viewerPlayerId && state.phase === 'RACING') {
      return { ...r, mastermindPrediction: r.mastermindPrediction ? 'SECRET' : undefined };
    }
    return r;
  });

  const { blindPicks: _bp, unusedDeck, ...rest } = state;
  return {
    ...rest,
    activeRacers,
    myPlayerId: viewerPlayerId,
    blindPickStatus,
    unusedDeckCount: unusedDeck.length,
  };
}

function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

function addLog(state: GameState, kind: LogEntry['kind'], message: string) {
  state.logs.push({
    id: nextId('log'),
    timestamp: Date.now(),
    raceNumber: state.raceNumber,
    kind,
    message,
  });
  if (state.logs.length > 160) {
    state.logs = state.logs.slice(-160);
  }
}

function racerName(racerId: RacerId): string {
  const r = RACERS[racerId];
  return `${r.emoji} ${r.zhName}`;
}

function entryLabel(state: GameState, entry: ActiveRacer): string {
  const p = state.players.find((pl) => pl.id === entry.playerId);
  return `${racerName(entry.baseRacerId)}(${p?.name ?? '?'})`;
}

export function getEffectivePower(
  state: Pick<GameState, 'activeRacers'>,
  entry: ActiveRacer
): RacerId {
  if (entry.effectiveRacerId !== 'copycat') {
    return entry.effectiveRacerId;
  }
  if (entry.copiedRacerId) {
    return entry.copiedRacerId;
  }
  const leaders = getCurrentLeaders(state).filter((r) => r.entryId !== entry.entryId);
  if (leaders.length === 1) {
    const targetPower = leaders[0].effectiveRacerId;
    return targetPower === 'copycat' ? 'copycat' : targetPower;
  }
  return 'copycat';
}

function hasAlivePower(state: Pick<GameState, 'activeRacers'>, power: RacerId, excludeEntryId?: string): ActiveRacer[] {
  return state.activeRacers.filter(
    (r) =>
      !r.eliminated &&
      r.finishedRank === null &&
      r.entryId !== excludeEntryId &&
      getEffectivePower(state, r) === power
  );
}

function getAliveUnfinished(state: Pick<GameState, 'activeRacers'>): ActiveRacer[] {
  return state.activeRacers.filter((r) => !r.eliminated && r.finishedRank === null);
}

function getCurrentLeaders(state: Pick<GameState, 'activeRacers'>): ActiveRacer[] {
  const candidates = getAliveUnfinished(state);
  if (candidates.length === 0) return [];
  const maxPos = Math.max(...candidates.map((r) => r.position));
  return candidates.filter((r) => r.position === maxPos);
}

function getLastPlaceRacers(state: GameState): ActiveRacer[] {
  const candidates = getAliveUnfinished(state);
  if (candidates.length === 0) return [];
  const minPos = Math.min(...candidates.map((r) => r.position));
  return candidates.filter((r) => r.position === minPos);
}

/**
 * Official CMYK rulebook resolution order for simultaneous effects:
 * Current active player first, then remaining racers strictly in clockwise turn order.
 */
function sortByPriority(state: GameState, racers: ActiveRacer[]): ActiveRacer[] {
  const order = state.turn?.turnOrder ?? state.activeRacers.map((r) => r.entryId);
  const activeIdx = state.turn ? state.turn.turnIndex : 0;

  return [...racers].sort((a, b) => {
    const idxA = order.indexOf(a.entryId);
    const idxB = order.indexOf(b.entryId);
    const relA = idxA === -1 ? order.length : (idxA - activeIdx + order.length) % order.length;
    const relB = idxB === -1 ? order.length : (idxB - activeIdx + order.length) % order.length;
    return relA - relB;
  });
}

function isRaceFinished(state: GameState): boolean {
  const finishedCount = state.activeRacers.filter((r) => r.finishedRank !== null).length;
  return finishedCount >= 2 || getAliveUnfinished(state).length === 0;
}

function syncCopycatDynamic(state: GameState) {
  for (const r of getAliveUnfinished(state)) {
    if (r.effectiveRacerId !== 'copycat') continue;
    const leaders = getCurrentLeaders(state).filter((l) => l.entryId !== r.entryId);
    if (leaders.length === 1) {
      const target = leaders[0].effectiveRacerId;
      r.copiedRacerId = target === 'copycat' ? undefined : target;
    } else if (leaders.length > 1) {
      if (!r.copiedRacerId || !leaders.some((l) => getEffectivePower(state, l) === r.copiedRacerId)) {
        // Default pick first leader until player tie-breaks or auto-picks
        const target = leaders[0].effectiveRacerId;
        r.copiedRacerId = target === 'copycat' ? undefined : target;
      }
    } else {
      r.copiedRacerId = undefined;
    }
  }
}

// ==========================================
// CMYK Rule #8: Exact 1-Loop Infinite Loop Guard
// ==========================================

let loopGuardDepth = 0;
let loopSeenKeys = new Set<string>();
let loopBreakLogged = false;

function withLoopGuard<T>(fn: () => T): T {
  const isOuter = loopGuardDepth === 0;
  if (isOuter) {
    loopSeenKeys = new Set<string>();
    loopBreakLogged = false;
  }
  loopGuardDepth += 1;
  try {
    return fn();
  } finally {
    loopGuardDepth -= 1;
    if (loopGuardDepth === 0) {
      loopSeenKeys.clear();
      loopBreakLogged = false;
    }
  }
}

function getBoardPosSignature(state: GameState): string {
  return state.activeRacers
    .filter((r) => !r.eliminated && r.finishedRank === null)
    .map((r) => `${r.entryId}@${r.position}`)
    .sort()
    .join(',');
}

/**
 * Returns true if this exact (kind, subject, boardPositions) state has already occurred
 * within the current action chain — meaning we completed 1 full loop and must stop per CMYK Rule #8.
 */
function hitInfiniteLoop(state: GameState, kind: string, subject: string): boolean {
  if (loopGuardDepth === 0) return false;
  const key = `${kind}:${subject}|${getBoardPosSignature(state)}`;
  if (loopSeenKeys.has(key)) {
    if (!loopBreakLogged) {
      loopBreakLogged = true;
      addLog(state, 'system', '🔁 检测到死循环，按 CMYK 官方规则结算 1 圈后终止！');
    }
    return true;
  }
  loopSeenKeys.add(key);
  return false;
}

function triggerScoochers(state: GameState, sourceEntryId: string, rng: RngFn) {
  if (state.powerTriggerDepth >= 10 || isRaceFinished(state)) return;
  const scoochers = sortByPriority(state, hasAlivePower(state, 'scoocher', sourceEntryId));
  for (const sc of scoochers) {
    if (isRaceFinished(state) || sc.eliminated || sc.finishedRank !== null) break;
    if (hitInfiniteLoop(state, 'scoocher', sc.entryId)) continue;
    state.powerTriggerDepth += 1;
    addLog(state, 'power', `${entryLabel(state, sc)} 发动【顺风蹭步】，前进 1 格！`);
    moveRacerSteps(state, sc.entryId, 1, { isMainMove: false, skipScoocher: true }, rng);
    state.powerTriggerDepth -= 1;
  }
}

function notifyPowerTriggered(state: GameState, sourceEntryId: string, rng: RngFn) {
  triggerScoochers(state, sourceEntryId, rng);
}

function enforceHugeBaby(state: GameState, rng: RngFn) {
  const babies = sortByPriority(state, hasAlivePower(state, 'huge_baby'));
  for (const baby of babies) {
    if (baby.position <= 0 || baby.position >= TRACKS[state.trackSide].length) continue;
    const others = state.activeRacers.filter(
      (r) =>
        !r.eliminated &&
        r.finishedRank === null &&
        r.entryId !== baby.entryId &&
        r.position === baby.position
    );
    for (const other of others) {
      if (hitInfiniteLoop(state, 'baby', `${baby.entryId}:${other.entryId}`)) continue;
      const prevPos = other.position;
      const pushPos = Math.max(0, baby.position - 1);
      other.position = pushPos;
      addLog(
        state,
        'power',
        `${entryLabel(state, baby)} 发动【体型占道】，将 ${entryLabel(state, other)} 挤回第 ${pushPos} 格！`
      );
      if (
        pushPos > 0 &&
        pushPos < TRACKS[state.trackSide].length &&
        state.powerTriggerDepth < 8 &&
        !other.eliminated &&
        other.finishedRank === null &&
        !isRaceFinished(state)
      ) {
        state.powerTriggerDepth += 1;
        handleSpaceAndStopInteractions(state, other, prevPos, true, false, rng);
        state.powerTriggerDepth -= 1;
      }
      if (!isRaceFinished(state)) {
        notifyPowerTriggered(state, baby.entryId, rng);
      }
    }
  }
}

function awardBronze1(state: GameState, playerId: string, count = 1) {
  const p = state.players.find((pl) => pl.id === playerId);
  if (p) {
    p.chips.bronze1 += count;
  }
}

function handleFinishLine(state: GameState, finisher: ActiveRacer, rng: RngFn) {
  if (finisher.finishedRank !== null || finisher.eliminated) return;
  const currentFinished = state.activeRacers.filter((r) => r.finishedRank !== null).length;
  if (currentFinished >= 2) return;

  const rank = currentFinished + 1;
  finisher.finishedRank = rank;
  addLog(state, 'finish', `🏁 ${entryLabel(state, finisher)} 冲过终点线，获得第 ${rank} 名！`);

  // Check Mastermind prediction if someone just finished 1st
  if (rank === 1) {
    const masterminds = getAliveUnfinished(state).filter(
      (r) => getEffectivePower(state, r) === 'mastermind' && r.mastermindPrediction === finisher.entryId
    );
    if (masterminds.length > 0) {
      const mm = sortByPriority(state, masterminds)[0];
      mm.finishedRank = 2;
      addLog(
        state,
        'power',
        `🕵️ ${entryLabel(state, mm)} 的【稳坐钓鱼台】预言命中！比赛立刻结束，直接夺得第 2 名！`
      );
      notifyPowerTriggered(state, mm.entryId, rng);
    }
  }

  if (isRaceFinished(state)) {
    concludeCurrentRace(state);
  }
}

function concludeCurrentRace(state: GameState) {
  if (state.phase === 'RACE_END' || state.phase === 'GAME_OVER') return;

  const first = state.activeRacers.find((r) => r.finishedRank === 1) ?? null;
  const second = state.activeRacers.find((r) => r.finishedRank === 2) ?? null;

  const chipTable = state.settings.progressiveScoring
    ? RACE_CHIP_VALUES.progressive
    : RACE_CHIP_VALUES.flat;
  const values = chipTable[Math.min(state.raceNumber - 1, chipTable.length - 1)];

  if (first) {
    const p1 = state.players.find((p) => p.id === first.playerId);
    if (p1) p1.chips.gold.push(values.gold);
    if (!state.previousWinners.includes(first.baseRacerId)) {
      state.previousWinners.push(first.baseRacerId);
    }
  }
  if (second) {
    const p2 = state.players.find((p) => p.id === second.playerId);
    if (p2) p2.chips.silver.push(values.silver);
  }

  // Sisyphus remaining chips are converted to player bronze1 at race end
  for (const r of state.activeRacers) {
    if (r.sisyphusChips > 0) {
      awardBronze1(state, r.playerId, r.sisyphusChips);
      addLog(
        state,
        'power',
        `${entryLabel(state, r)} 本场保住了 ${r.sisyphusChips} 枚西西弗斯筹码，计入总分！`
      );
      r.sisyphusChips = 0;
    }
  }

  const record: RaceHistoryRecord = {
    raceNumber: state.raceNumber,
    track: state.trackSide,
    firstEntryId: first?.entryId ?? null,
    firstRacerId: first?.baseRacerId ?? null,
    firstPlayerId: first?.playerId ?? null,
    secondEntryId: second?.entryId ?? null,
    secondRacerId: second?.baseRacerId ?? null,
    secondPlayerId: second?.playerId ?? null,
    goldPoints: first ? values.gold : 0,
    silverPoints: second ? values.silver : 0,
  };
  state.raceHistory.push(record);

  state.pendingPrompts = [];
  state.continuation = null;
  state.phase = state.raceNumber >= 4 ? 'GAME_OVER' : 'RACE_END';

  addLog(
    state,
    'finish',
    `🏆 第 ${state.raceNumber} 场结束！冠军：${first ? `${entryLabel(state, first)} (+${values.gold}分)` : '无'}，亚军：${second ? `${entryLabel(state, second)} (+${values.silver}分)` : '无'}`
  );
}

export function warpRacerTo(
  state: GameState,
  entryId: string,
  targetSpace: number,
  rng: RngFn,
  afterTrackSpace?: () => void
) {
  const racer = state.activeRacers.find((r) => r.entryId === entryId);
  if (!racer || racer.eliminated || racer.finishedRank !== null || isRaceFinished(state)) return;

  const track = TRACKS[state.trackSide];
  const prevPos = racer.position;
  const clamped = Math.max(0, Math.min(track.length, targetSpace));
  racer.position = clamped;

  if (clamped >= track.length) {
    handleFinishLine(state, racer, rng);
    return;
  }

  let fired = false;
  const fireOnce = () => {
    if (!fired && afterTrackSpace && !isRaceFinished(state)) {
      fired = true;
      afterTrackSpace();
    }
  };

  if (clamped > 0 && state.powerTriggerDepth < 8) {
    state.powerTriggerDepth += 1;
    handleSpaceAndStopInteractions(state, racer, prevPos, true, false, rng, fireOnce);
    state.powerTriggerDepth -= 1;
    fireOnce();
  } else {
    enforceHugeBaby(state, rng);
    fireOnce();
  }
  syncCopycatDynamic(state);
}

export function moveRacerSteps(
  state: GameState,
  entryId: string,
  delta: number,
  opts: { isMainMove?: boolean; skipScoocher?: boolean; fromTrackArrow?: boolean },
  rng: RngFn,
  afterTrackSpace?: () => void
) {
  const racer = state.activeRacers.find((r) => r.entryId === entryId);
  if (!racer || racer.eliminated || racer.finishedRank !== null || isRaceFinished(state)) return;
  if (delta === 0) return;

  const track = TRACKS[state.trackSide];
  const startPos = racer.position;
  const myPower = getEffectivePower(state, racer);

  let firedAfterTrack = false;
  const fireAfterTrackOnce = () => {
    if (!firedAfterTrack && afterTrackSpace && !isRaceFinished(state)) {
      firedAfterTrack = true;
      afterTrackSpace();
    }
  };

  // Backward movement — Leaptoad skips occupied spaces backward too, and landing still triggers special spaces!
  if (delta < 0) {
    let cursor = startPos;
    let stepsLeft = Math.abs(delta);
    let skippedCount = 0;
    const isLeaptoad = myPower === 'leaptoad';
    while (stepsLeft > 0) {
      cursor -= 1;
      if (cursor <= 0) {
        cursor = 0;
        break;
      }
      if (isLeaptoad) {
        const occupied = state.activeRacers.some(
          (other) =>
            !other.eliminated &&
            other.finishedRank === null &&
            other.entryId !== racer.entryId &&
            other.position === cursor
        );
        if (occupied) {
          skippedCount += 1;
          continue; // Skip occupied space without consuming a backward step!
        }
      }
      stepsLeft -= 1;
    }

    const newPos = Math.max(0, cursor);
    racer.position = newPos;
    if (isLeaptoad && skippedCount > 0) {
      addLog(
        state,
        'power',
        `🐸 ${entryLabel(state, racer)} 发动【蛙跳越人】，后退时跳过 ${skippedCount} 个占道格抵达第 ${newPos} 格！`
      );
    }
    addLog(state, 'info', `${entryLabel(state, racer)} 后退了 ${startPos - newPos} 格（当前第 ${newPos} 格）。`);
    if (newPos > 0) {
      handleSpaceAndStopInteractions(state, racer, startPos, true, false, rng, fireAfterTrackOnce);
      fireAfterTrackOnce();
    } else {
      enforceHugeBaby(state, rng);
      fireAfterTrackOnce();
    }
    if (isLeaptoad && skippedCount > 0 && !opts.skipScoocher) {
      for (let i = 0; i < skippedCount && !isRaceFinished(state) && state.powerTriggerDepth < 10; i++) {
        notifyPowerTriggered(state, racer.entryId, rng);
      }
    }
    syncCopycatDynamic(state);
    return;
  }

  // Forward movement (with Leaptoad space-skipping & Stickler exact-finish check)
  let cursor = startPos;
  let skippedCount = 0;
  const isLeaptoad = myPower === 'leaptoad';
  const opponentSticklers = hasAlivePower(state, 'stickler', racer.entryId);

  let stepsLeft = delta;
  let overshot = false;
  while (stepsLeft > 0) {
    cursor += 1;
    if (cursor > track.length) {
      overshot = true;
      break;
    }
    if (isLeaptoad && cursor < track.length) {
      const occupied = state.activeRacers.some(
        (other) =>
          !other.eliminated &&
          other.finishedRank === null &&
          other.entryId !== racer.entryId &&
          other.position === cursor
      );
      if (occupied) {
        skippedCount += 1;
        continue; // Skip occupied space without consuming a step!
      }
    }
    stepsLeft -= 1;
  }

  if (overshot && opponentSticklers.length > 0) {
    const stickler = sortByPriority(state, opponentSticklers)[0];
    addLog(
      state,
      'power',
      `📏 ${entryLabel(state, stickler)} 发动【卡线执法】！${entryLabel(state, racer)} 超出终点所需步数，本次不移动！`
    );
    notifyPowerTriggered(state, stickler.entryId, rng);
    return;
  }

  const finalPos = Math.min(track.length, cursor);
  const leapSkipped = isLeaptoad ? skippedCount : 0;
  if (leapSkipped > 0) {
    addLog(
      state,
      'power',
      `🐸 ${entryLabel(state, racer)} 发动【蛙跳越人】，跳过 ${leapSkipped} 个占道格抵达第 ${finalPos} 格！`
    );
  }

  // Identify racers passed during this move (started behind, ended strictly ahead)
  const passedRacers = sortByPriority(
    state,
    getAliveUnfinished(state).filter(
      (other) =>
        other.entryId !== racer.entryId &&
        other.position > startPos &&
        other.position < finalPos
    )
  );

  racer.position = finalPos;
  if (finalPos !== startPos) {
    addLog(state, 'info', `${entryLabel(state, racer)} 前进到第 ${finalPos} 格。`);
  }

  // Check finish line immediately
  if (finalPos >= track.length) {
    // Passing powers can still trigger? Usually passing happens before crossing finish,
    // handle Finish first if race ends.
    handleFinishLine(state, racer, rng);
    if (isRaceFinished(state)) return;
  }

  // Trigger Scoocher AFTER Leaptoad actually lands at finalPos (once per skipped space)
  if (leapSkipped > 0 && !opts.skipScoocher) {
    for (let i = 0; i < leapSkipped && !isRaceFinished(state) && state.powerTriggerDepth < 10; i++) {
      notifyPowerTriggered(state, racer.entryId, rng);
    }
    if (isRaceFinished(state)) return;
  }

  // Suckerfish check: any alive Suckerfish that was sharing startPos (> 0) with mover
  if (startPos > 0 && finalPos > startPos && !racer.eliminated) {
    const suckers = sortByPriority(
      state,
      hasAlivePower(state, 'suckerfish', racer.entryId).filter((s) => s.position === startPos)
    );
    for (const sf of suckers) {
      if (isRaceFinished(state)) break;
      state.pendingPrompts.push({
        id: nextId('prompt'),
        type: 'SUCKERFISH_FOLLOW',
        playerId: sf.playerId,
        entryId: sf.entryId,
        leaderEntryId: racer.entryId,
        targetSpace: racer.position,
      });
    }
  }

  // ON_PASS triggers (Centaur & Banana)
  for (const passed of passedRacers) {
    if (isRaceFinished(state) || racer.eliminated) break;
    if (myPower === 'centaur' && !passed.eliminated && passed.finishedRank === null) {
      addLog(
        state,
        'power',
        `🐎 ${entryLabel(state, racer)} 发动【铁蹄猛踹】，将被超越的 ${entryLabel(state, passed)} 踹退 2 格！`
      );
      moveRacerSteps(state, passed.entryId, -2, { isMainMove: false }, rng);
      if (!opts.skipScoocher && !isRaceFinished(state)) {
        notifyPowerTriggered(state, racer.entryId, rng);
      }
    }
    if (
      getEffectivePower(state, passed) === 'banana' &&
      !racer.eliminated &&
      racer.finishedRank === null &&
      !racer.tripped
    ) {
      racer.tripped = true;
      addLog(
        state,
        'power',
        `🍌 ${entryLabel(state, passed)} 的【滑倒陷阱】触发！超越它的 ${entryLabel(state, racer)} 摔倒了！`
      );
      if (!opts.skipScoocher) notifyPowerTriggered(state, passed.entryId, rng);
    }
  }

  if (isRaceFinished(state) || racer.eliminated || racer.finishedRank !== null) {
    syncCopycatDynamic(state);
    return;
  }

  // Stop interactions & track space
  handleSpaceAndStopInteractions(
    state,
    racer,
    startPos,
    true,
    opts.fromTrackArrow ?? false,
    rng,
    fireAfterTrackOnce
  );
  fireAfterTrackOnce();
  syncCopycatDynamic(state);
}

function handleSpaceAndStopInteractions(
  state: GameState,
  mover: ActiveRacer,
  _startPos: number,
  allowTrackSpace: boolean,
  _alreadyFromArrow: boolean,
  rng: RngFn,
  afterTrackSpace?: () => void
) {
  if (isRaceFinished(state) || mover.eliminated || mover.finishedRank !== null) return;
  const track = TRACKS[state.trackSide];
  if (mover.position <= 0 || mover.position >= track.length) return;

  // 1. Track Space Effect
  if (allowTrackSpace) {
    const space = track.spaces[mover.position];
    if (space?.effect === 'trip') {
      if (!mover.tripped) {
        mover.tripped = true;
        addLog(state, 'track', `🪨 ${entryLabel(state, mover)} 踩到绊倒岩石，摔倒了（跳过下次主移动）！`);
      }
    } else if (space?.effect === 'star') {
      awardBronze1(state, mover.playerId, 1);
      addLog(state, 'track', `⭐ ${entryLabel(state, mover)} 停在星星格，获得 1 枚铜筹码（+1 分）！`);
    } else if (space?.effect === 'arrow' && space.arrowDelta && state.powerTriggerDepth < 8) {
      if (hitInfiniteLoop(state, 'arrow', `${mover.entryId}@${mover.position}`)) {
        return;
      }
      state.powerTriggerDepth += 1;
      addLog(
        state,
        'track',
        `➡️ ${entryLabel(state, mover)} 踩中箭头格（${space.arrowDelta > 0 ? `+${space.arrowDelta}` : space.arrowDelta}）！`
      );
      moveRacerSteps(state, mover.entryId, space.arrowDelta, { isMainMove: false, fromTrackArrow: true }, rng);
      state.powerTriggerDepth -= 1;
      return; // After arrow displacement, stop handling happened at destination
    }
  }

  if (afterTrackSpace) {
    afterTrackSpace();
  }

  if (isRaceFinished(state) || mover.eliminated || mover.finishedRank !== null) return;

  const pos = mover.position;
  const othersOnSpace = sortByPriority(
    state,
    getAliveUnfinished(state).filter((r) => r.entryId !== mover.entryId && r.position === pos)
  );

  // 2. Romantic (if mover stops on a space that had exactly 1 other racer)
  if (othersOnSpace.length === 1) {
    const romantics = sortByPriority(state, hasAlivePower(state, 'romantic'));
    for (const rom of romantics) {
      if (isRaceFinished(state) || state.powerTriggerDepth >= 10) break;
      state.powerTriggerDepth += 1;
      addLog(state, 'power', `💘 ${entryLabel(state, rom)} 触发【二人世界】，兴奋前进 2 格！`);
      moveRacerSteps(state, rom.entryId, 2, { isMainMove: false }, rng);
      if (!isRaceFinished(state)) notifyPowerTriggered(state, rom.entryId, rng);
      state.powerTriggerDepth -= 1;
    }
  }

  if (isRaceFinished(state) || mover.eliminated || mover.finishedRank !== null) return;

  // Refresh others on space after Romantic may have moved
  const currentOthers = sortByPriority(
    state,
    getAliveUnfinished(state).filter((r) => r.entryId !== mover.entryId && r.position === mover.position)
  );

  const moverPower = getEffectivePower(state, mover);

  // 3. M.O.U.T.H. (if mover is MOUTH and exactly 1 other racer on space)
  if (moverPower === 'mouth' && currentOthers.length === 1) {
    const victim = currentOthers[0];
    victim.eliminated = true;
    addLog(
      state,
      'power',
      `👄 ${entryLabel(state, mover)} 发动【一口吞掉】，把 ${entryLabel(state, victim)} 吃出本场比赛！`
    );
    notifyPowerTriggered(state, mover.entryId, rng);
  }

  // 4. Baba Yaga (if mover is Baba Yaga -> trip others; if any other is Baba Yaga -> trip mover)
  if (moverPower === 'baba_yaga' && currentOthers.length > 0) {
    for (const target of currentOthers) {
      if (!target.eliminated && !target.tripped) {
        target.tripped = true;
        addLog(state, 'power', `🏚️ ${entryLabel(state, mover)} 的【鸡脚小屋】绊倒了 ${entryLabel(state, target)}！`);
        notifyPowerTriggered(state, mover.entryId, rng);
      }
    }
  } else {
    for (const other of currentOthers) {
      if (!other.eliminated && !mover.tripped && getEffectivePower(state, other) === 'baba_yaga') {
        mover.tripped = true;
        addLog(state, 'power', `🏚️ ${entryLabel(state, other)} 的【鸡脚小屋】绊倒了 ${entryLabel(state, mover)}！`);
        notifyPowerTriggered(state, other.entryId, rng);
        break;
      }
    }
  }

  // 5. Huge Baby enforcement (cannot share space > 0)
  enforceHugeBaby(state, rng);

  // 6. Duelist (whenever another racer shares space with Duelist)
  const postBabyOthers = sortByPriority(
    state,
    getAliveUnfinished(state).filter((r) => r.entryId !== mover.entryId && r.position === mover.position)
  );
  if (mover.position > 0 && mover.position < track.length && postBabyOthers.length > 0 && !mover.eliminated) {
    if (moverPower === 'duelist') {
      const opp = postBabyOthers[0];
      resolveDuel(state, mover, opp, rng);
    } else {
      for (const other of postBabyOthers) {
        if (!other.eliminated && getEffectivePower(state, other) === 'duelist') {
          resolveDuel(state, other, mover, rng);
          if (isRaceFinished(state)) break;
        }
      }
    }
  }
}

function resolveDuel(state: GameState, duelist: ActiveRacer, opponent: ActiveRacer, rng: RngFn) {
  if (state.powerTriggerDepth >= 10 || isRaceFinished(state)) return;
  if (duelist.eliminated || opponent.eliminated || duelist.finishedRank !== null || opponent.finishedRank !== null) {
    return;
  }
  if (hitInfiniteLoop(state, 'duel', `${duelist.entryId}:${opponent.entryId}`)) return;
  state.powerTriggerDepth += 1;
  const r1 = rollDie(rng);
  const r2 = rollDie(rng);
  const duelistWins = r1 >= r2;
  const winner = duelistWins ? duelist : opponent;
  addLog(
    state,
    'power',
    `⚔️ ${entryLabel(state, duelist)} 发起决斗！${entryLabel(state, duelist)} 掷出 ${r1} vs ${entryLabel(state, opponent)} 掷出 ${r2} → ${entryLabel(state, winner)} 获胜前进 2 格！`
  );
  moveRacerSteps(state, winner.entryId, 2, { isMainMove: false }, rng);
  if (!isRaceFinished(state)) notifyPowerTriggered(state, duelist.entryId, rng);
  state.powerTriggerDepth -= 1;
}

// ==========================================
// Game Lifecycle & Turn Progression
// ==========================================

function setupSnakeDraft(state: GameState, rng: RngFn) {
  const playerCount = state.players.length;
  const picksPerPlayer = playerCount === 2 ? 8 : 4;
  const order = shuffle(state.players.map((p) => p.id), rng);
  const sequence: string[] = [];
  for (let round = 0; round < picksPerPlayer; round++) {
    const dir = round % 2 === 0 ? order : [...order].reverse();
    sequence.push(...dir);
  }

  const shuffledRacers = shuffle(ALL_RACER_IDS, rng);
  const totalNeeded = playerCount * picksPerPlayer;
  const poolSize = Math.min(shuffledRacers.length, totalNeeded + state.settings.draftPoolBuffer);

  state.phase = 'DRAFT';
  state.draftSequence = sequence;
  state.draftStep = 0;
  state.draftPool = shuffledRacers.slice(0, poolSize);
  state.unusedDeck = shuffledRacers.slice(poolSize);
  addLog(
    state,
    'system',
    `🎯 开始蛇形选秀！共 ${playerCount} 位玩家，每人轮抽 ${picksPerPlayer} 名选手，首轮顺位：${order
      .map((id) => state.players.find((p) => p.id === id)?.name)
      .join(' → ')}`
  );
}

function enterBlindPickPhase(state: GameState) {
  state.raceNumber += 1;
  state.trackSide = RACE_TRACK_SCHEDULE[(state.raceNumber - 1) % RACE_TRACK_SCHEDULE.length];
  state.phase = 'BLIND_PICK';
  state.blindPicks = {};
  state.activeRacers = [];
  state.turn = null;
  state.pendingPrompts = [];
  state.continuation = null;
  addLog(
    state,
    'system',
    `📣 第 ${state.raceNumber} 场比赛准备开始！本场赛道：${TRACKS[state.trackSide].zhName}。请各位秘密选择出战选手！`
  );
}

function revealBlindPicksAndStartBeforeRace(state: GameState, rng: RngFn) {
  const entries: ActiveRacer[] = [];
  const startOrderPlayers = shuffle([...state.players], rng);
  const maxSlots = state.players.length === 2 ? 2 : 1;

  for (let slot = 0; slot < maxSlots; slot++) {
    for (const p of startOrderPlayers) {
      const picks = state.blindPicks[p.id] ?? [];
      const racerId = picks[slot];
      if (!racerId) continue;
      p.usedRacers.push(racerId);
      entries.push({
        entryId: `${p.id}:${racerId}`,
        playerId: p.id,
        baseRacerId: racerId,
        effectiveRacerId: racerId,
        position: 0,
        tripped: false,
        eliminated: false,
        finishedRank: null,
        hasTakenFirstTurn: false,
        sisyphusChips: racerId === 'sisyphus' ? 4 : 0,
      });
    }
  }

  state.activeRacers = entries;
  state.phase = 'BEFORE_RACE';
  addLog(
    state,
    'system',
    `🎬 同步亮牌！参赛阵容：${entries.map((e) => entryLabel(state, e)).join('、')}`
  );

  // Queue BEFORE_RACE prompts (Egg, Twin) and Sisyphus setup
  for (const e of entries) {
    if (e.effectiveRacerId === 'sisyphus') {
      e.sisyphusChips = 4;
      addLog(state, 'power', `🪨 ${entryLabel(state, e)} 发动【滚石宿命】，赛前先拿 4 枚 1 分筹码！`);
    } else if (e.effectiveRacerId === 'egg') {
      const pool = state.unusedDeck.length >= 3 ? state.unusedDeck.slice(0, 3) : shuffle(ALL_RACER_IDS, rng).slice(0, 3);
      state.unusedDeck = state.unusedDeck.slice(3);
      state.pendingPrompts.push({
        id: nextId('prompt'),
        type: 'EGG_PICK',
        playerId: e.playerId,
        entryId: e.entryId,
        options: pool,
      });
    } else if (e.effectiveRacerId === 'twin') {
      if (state.previousWinners.length > 0) {
        state.pendingPrompts.push({
          id: nextId('prompt'),
          type: 'TWIN_PICK',
          playerId: e.playerId,
          entryId: e.entryId,
          options: [...state.previousWinners],
        });
      } else {
        addLog(state, 'power', `👯 ${entryLabel(state, e)} 暂无前场冠军可复制，本场以普通身份参赛。`);
      }
    }
  }

  if (state.pendingPrompts.length === 0) {
    beginRacingLoop(state, rng);
  } else {
    state.continuation = { type: 'START_RACE_AFTER_BEFORE_PROMPTS' };
  }
}

function beginRacingLoop(state: GameState, rng: RngFn) {
  state.phase = 'RACING';
  const order = state.activeRacers.map((r) => r.entryId);
  state.turn = {
    activeEntryId: order[0],
    turnOrder: order,
    turnIndex: 0,
    turnStartPos: 0,
    subPhase: 'PRE_MOVE_PROMPTS',
    currentRoll: null,
    rerollsUsed: 0,
    dicemongerUsedByActive: false,
    geniusPrediction: null,
    rocketDoubled: false,
    alchemistUsed: false,
    extraTurnGranted: false,
    skipperNextEntryId: null,
    preMoveDone: {},
  };
  startCurrentTurn(state, rng);
}

function startCurrentTurn(state: GameState, rng: RngFn) {
  if (!state.turn || isRaceFinished(state)) return;

  // Ensure activeEntryId points to an alive unfinished racer
  let guard = 0;
  while (guard < state.turn.turnOrder.length) {
    const candidateId = state.turn.turnOrder[state.turn.turnIndex];
    const candidate = state.activeRacers.find((r) => r.entryId === candidateId);
    if (candidate && !candidate.eliminated && candidate.finishedRank === null) {
      state.turn.activeEntryId = candidateId;
      break;
    }
    state.turn.turnIndex = (state.turn.turnIndex + 1) % state.turn.turnOrder.length;
    guard += 1;
  }

  const active = state.activeRacers.find((r) => r.entryId === state.turn!.activeEntryId);
  if (!active || active.eliminated || active.finishedRank !== null) {
    concludeCurrentRace(state);
    return;
  }

  state.turn.turnStartPos = active.position;
  state.turn.subPhase = 'PRE_MOVE_PROMPTS';
  state.turn.currentRoll = null;
  state.turn.rerollsUsed = 0;
  state.turn.dicemongerUsedByActive = false;
  state.turn.geniusPrediction = null;
  state.turn.rocketDoubled = false;
  state.turn.alchemistUsed = false;
  state.turn.extraTurnGranted = false;
  state.turn.skipperNextEntryId = null;
  state.turn.preMoveDone = {};

  addLog(state, 'info', `👉 轮到 ${entryLabel(state, active)} 的回合（当前第 ${active.position} 格）。`);

  // Check Tripped status first!
  if (active.tripped) {
    active.tripped = false;
    addLog(state, 'info', `🤕 ${entryLabel(state, active)} 摔倒站起，跳过本次主移动！`);
    finishTurnAndAdvance(state, rng);
    return;
  }

  syncCopycatDynamic(state);

  // Mastermind first-turn prediction
  if (!active.hasTakenFirstTurn && getEffectivePower(state, active) === 'mastermind' && !active.mastermindPrediction) {
    const candidates = getAliveUnfinished(state)
      .filter((r) => r.entryId !== active.entryId)
      .map((r) => r.entryId);
    if (candidates.length > 0) {
      state.turn.subPhase = 'RESOLVING_PROMPT';
      state.pendingPrompts.push({
        id: nextId('prompt'),
        type: 'MASTERMIND_PREDICT',
        playerId: active.playerId,
        entryId: active.entryId,
        candidates,
      });
      state.continuation = { type: 'CONTINUE_BEFORE_MAIN_MOVE', entryId: active.entryId };
      return;
    }
  }

  active.hasTakenFirstTurn = true;
  continueBeforeMainMove(state, active.entryId, rng);
}

function continueBeforeMainMove(state: GameState, entryId: string, rng: RngFn) {
  if (!state.turn || isRaceFinished(state)) return;
  const active = state.activeRacers.find((r) => r.entryId === entryId);
  if (!active || active.eliminated || active.finishedRank !== null) {
    finishTurnAndAdvance(state, rng);
    return;
  }

  active.hasTakenFirstTurn = true;
  const power = getEffectivePower(state, active);

  // Copycat tie-break prompt: when tied leaders > 1 on Copycat's turn, let Copycat pick which one to copy!
  if (
    active.effectiveRacerId === 'copycat' &&
    !state.turn.preMoveDone.copycatTieAsked
  ) {
    state.turn.preMoveDone.copycatTieAsked = true;
    const leaders = getCurrentLeaders(state).filter((l) => l.entryId !== active.entryId);
    const distinctPowers = new Set(leaders.map((l) => l.effectiveRacerId));
    if (leaders.length > 1 && distinctPowers.size > 1) {
      state.turn.subPhase = 'RESOLVING_PROMPT';
      state.pendingPrompts.push({
        id: nextId('prompt'),
        type: 'COPYCAT_TIE_PICK',
        playerId: active.playerId,
        entryId: active.entryId,
        candidates: leaders.map((l) => ({
          entryId: l.entryId,
          racerId: l.effectiveRacerId,
        })),
      });
      state.continuation = { type: 'CONTINUE_BEFORE_MAIN_MOVE', entryId: active.entryId };
      return;
    }
  }

  // Lovable Loser: alone in last place -> +1 bronze1
  if (power === 'lovable_loser' && !state.turn.preMoveDone.lovableLoser) {
    state.turn.preMoveDone.lovableLoser = true;
    const lasts = getLastPlaceRacers(state);
    if (lasts.length === 1 && lasts[0].entryId === active.entryId) {
      awardBronze1(state, active.playerId, 1);
      addLog(state, 'power', `🥺 ${entryLabel(state, active)} 独自垫底，触发【垫底低保】获得 1 枚铜筹码！`);
      notifyPowerTriggered(state, active.entryId, rng);
    }
  }

  // Party Animal: pull all others 1 space toward Party Animal
  if (power === 'party_animal' && !state.turn.preMoveDone.partyAnimal) {
    state.turn.preMoveDone.partyAnimal = true;
    const others = sortByPriority(
      state,
      getAliveUnfinished(state).filter(
        (r) => r.entryId !== active.entryId && r.position !== active.position
      )
    );
    if (others.length > 0) {
      addLog(state, 'power', `🥳 ${entryLabel(state, active)} 发动【派对引力】，其他选手向其靠拢 1 格！`);
      for (const other of others) {
        if (isRaceFinished(state)) break;
        if (other.position < active.position) {
          moveRacerSteps(state, other.entryId, 1, { isMainMove: false }, rng);
        } else if (other.position > active.position) {
          moveRacerSteps(state, other.entryId, -1, { isMainMove: false }, rng);
        }
      }
      if (!isRaceFinished(state)) notifyPowerTriggered(state, active.entryId, rng);
      if (isRaceFinished(state)) return;
    }
  }

  // Cheerleader optional prompt
  if (power === 'cheerleader' && !state.turn.preMoveDone.cheerleader) {
    state.turn.preMoveDone.cheerleader = true;
    const lasts = getLastPlaceRacers(state);
    if (lasts.length > 0) {
      state.turn.subPhase = 'RESOLVING_PROMPT';
      state.pendingPrompts.push({
        id: nextId('prompt'),
        type: 'CHEERLEADER_ASK',
        playerId: active.playerId,
        entryId: active.entryId,
        lastPlaceEntryIds: lasts.map((r) => r.entryId),
      });
      state.continuation = { type: 'CONTINUE_BEFORE_MAIN_MOVE', entryId: active.entryId };
      return;
    }
  }

  // Hypnotist optional prompt
  if (power === 'hypnotist' && !state.turn.preMoveDone.hypnotist) {
    state.turn.preMoveDone.hypnotist = true;
    const targets = getAliveUnfinished(state)
      .filter((r) => r.entryId !== active.entryId && r.position !== active.position)
      .map((r) => r.entryId);
    if (targets.length > 0) {
      state.turn.subPhase = 'RESOLVING_PROMPT';
      state.pendingPrompts.push({
        id: nextId('prompt'),
        type: 'HYPNOTIST_PICK',
        playerId: active.playerId,
        entryId: active.entryId,
        targets,
      });
      state.continuation = { type: 'CONTINUE_BEFORE_MAIN_MOVE', entryId: active.entryId };
      return;
    }
  }

  // Third Wheel optional prompt
  if (power === 'third_wheel' && !state.turn.preMoveDone.thirdWheel) {
    state.turn.preMoveDone.thirdWheel = true;
    const counts = new Map<number, number>();
    for (const r of getAliveUnfinished(state)) {
      if (r.position > 0 && r.position < TRACKS[state.trackSide].length) {
        counts.set(r.position, (counts.get(r.position) ?? 0) + 1);
      }
    }
    const validSpaces = Array.from(counts.entries())
      .filter(([, count]) => count === 2)
      .map(([space]) => space)
      .sort((a, b) => a - b);

    if (validSpaces.length > 0) {
      state.turn.subPhase = 'RESOLVING_PROMPT';
      state.pendingPrompts.push({
        id: nextId('prompt'),
        type: 'THIRD_WHEEL_PICK',
        playerId: active.playerId,
        entryId: active.entryId,
        spaces: validSpaces,
      });
      state.continuation = { type: 'CONTINUE_BEFORE_MAIN_MOVE', entryId: active.entryId };
      return;
    }
  }

  // Hare hubris check: if alone in 1st place, skip main move
  if (power === 'hare' && !state.turn.preMoveDone.hareChecked) {
    state.turn.preMoveDone.hareChecked = true;
    const leaders = getCurrentLeaders(state);
    if (leaders.length === 1 && leaders[0].entryId === active.entryId && active.position > 0) {
      addLog(state, 'power', `🐇 ${entryLabel(state, active)} 独自领跑触犯【龟兔赛跑】，傲慢小憩跳过本次主移动！`);
      notifyPowerTriggered(state, active.entryId, rng);
      finishTurnAndAdvance(state, rng);
      return;
    }
  }

  // If a pre-move effect (e.g. Party Animal pulling Baba Yaga, Hypnotist summoning Baba Yaga,
  // or Third Wheel warping onto TRIP!) tripped the active racer during this turn,
  // immediately stand up and skip THIS turn's main move!
  if (active.tripped) {
    active.tripped = false;
    addLog(state, 'info', `🤕 ${entryLabel(state, active)} 摔倒站起，跳过本次主移动！`);
    finishTurnAndAdvance(state, rng);
    return;
  }

  // Genius prediction prompt before roll
  if (power === 'genius' && !state.turn.preMoveDone.geniusAsked) {
    state.turn.preMoveDone.geniusAsked = true;
    state.turn.subPhase = 'RESOLVING_PROMPT';
    state.pendingPrompts.push({
      id: nextId('prompt'),
      type: 'GENIUS_PREDICT',
      playerId: active.playerId,
      entryId: active.entryId,
    });
    state.continuation = { type: 'CONTINUE_BEFORE_MAIN_MOVE', entryId: active.entryId };
    return;
  }

  // If a pre-move pull/move queued a Suckerfish prompt, resolve it before entering AWAIT_ROLL
  if (state.pendingPrompts.length > 0) {
    state.turn.subPhase = 'RESOLVING_PROMPT';
    state.continuation = { type: 'CONTINUE_BEFORE_MAIN_MOVE', entryId: active.entryId };
    return;
  }

  state.turn.subPhase = 'AWAIT_ROLL';
  state.continuation = null;
}

function handleMainRoll(state: GameState, active: ActiveRacer, dieRoll: number, rng: RngFn) {
  if (!state.turn) return;
  state.turn.currentRoll = dieRoll;
  const power = getEffectivePower(state, active);

  const hasDicemonger = hasAlivePower(state, 'dicemonger').length > 0;
  const maxRerolls = (power === 'magician' ? 2 : 0) + (hasDicemonger ? 1 : 0);
  const canReroll = state.turn.rerollsUsed < maxRerolls;
  const canAlchemist = power === 'alchemist' && (dieRoll === 1 || dieRoll === 2);
  const canRocketDouble = power === 'rocket_scientist';

  if (canReroll || canAlchemist || canRocketDouble) {
    state.turn.subPhase = 'POST_ROLL_DECISION';
    state.pendingPrompts.push({
      id: nextId('prompt'),
      type: 'POST_ROLL_DECISION',
      playerId: active.playerId,
      entryId: active.entryId,
      dieRoll,
      canReroll,
      canAlchemist,
      canRocketDouble,
    });
    return;
  }

  resolveFinalMainRoll(state, active, dieRoll, rng);
}

function resolveFinalMainRoll(state: GameState, active: ActiveRacer, dieRoll: number, rng: RngFn) {
  if (!state.turn || isRaceFinished(state)) return;
  const power = getEffectivePower(state, active);

  // Skipper: when ANY racer (including Skipper itself) rolls a 1 for main move, Skipper goes next!
  if (dieRoll === 1) {
    const skippers = sortByPriority(state, hasAlivePower(state, 'skipper'));
    if (skippers.length > 0) {
      state.turn.skipperNextEntryId = skippers[0].entryId;
      addLog(state, 'power', `⚓ 有人掷出 1！${entryLabel(state, skippers[0])} 发动【抢占先机】，下回合立刻插队行动！`);
      notifyPowerTriggered(state, skippers[0].entryId, rng);
    }
  }

  // Genius check
  if (power === 'genius' && state.turn.geniusPrediction === dieRoll) {
    state.turn.extraTurnGranted = true;
    addLog(state, 'power', `🧠 ${entryLabel(state, active)} 猜中了点数 ${dieRoll}！本回合结束后将再行动 1 次！`);
    notifyPowerTriggered(state, active.entryId, rng);
  }

  // Inchworm: when another racer rolls 1, they skip move & Inchworm moves 1
  if (dieRoll === 1) {
    const inchworms = sortByPriority(state, hasAlivePower(state, 'inchworm', active.entryId));
    if (inchworms.length > 0) {
      addLog(state, 'power', `🐛 ${entryLabel(state, active)} 掷出 1，触发【慢吞蠕动】跳过本次移动！`);
      for (const iw of inchworms) {
        if (isRaceFinished(state)) break;
        addLog(state, 'power', `🐛 ${entryLabel(state, iw)} 借机前进 1 格！`);
        moveRacerSteps(state, iw.entryId, 1, { isMainMove: false }, rng);
        if (!isRaceFinished(state)) notifyPowerTriggered(state, iw.entryId, rng);
      }
      finishTurnAndAdvance(state, rng);
      return;
    }
  }

  // Lackey: when another racer rolls 6, Lackey moves 2 BEFORE they move
  if (dieRoll === 6) {
    const lackeys = sortByPriority(state, hasAlivePower(state, 'lackey', active.entryId));
    for (const lk of lackeys) {
      if (isRaceFinished(state)) break;
      addLog(state, 'power', `🎩 ${entryLabel(state, active)} 掷出 6！${entryLabel(state, lk)} 发动【忠犬抢跑】抢先前进 2 格！`);
      moveRacerSteps(state, lk.entryId, 2, { isMainMove: false }, rng);
      if (!isRaceFinished(state)) notifyPowerTriggered(state, lk.entryId, rng);
    }
    if (isRaceFinished(state)) return;
  }

  // Sisyphus: when rolling 6, warp to Start & lose 1 chip
  if (power === 'sisyphus' && dieRoll === 6) {
    if (active.sisyphusChips > 0) {
      active.sisyphusChips -= 1;
    }
    addLog(
      state,
      'power',
      `🪨 ${entryLabel(state, active)} 掷出 6！触发【滚石宿命】，滚回起点并失去 1 枚筹码（剩余 ${active.sisyphusChips} 枚）！`
    );
    warpRacerTo(state, active.entryId, 0, rng);
    if (!isRaceFinished(state)) notifyPowerTriggered(state, active.entryId, rng);
    finishTurnAndAdvance(state, rng);
    return;
  }

  // Calculate final main move steps
  let baseSteps = state.turn.alchemistUsed ? 4 : dieRoll;
  if (state.turn.rocketDoubled) {
    baseSteps *= 2;
  }

  let mod = 0;
  const track = TRACKS[state.trackSide];

  if (power === 'blimp') {
    mod += state.turn.turnStartPos < track.secondCornerIndex ? 3 : -1;
  }
  if (power === 'hare') {
    mod += 2;
  }
  if (power === 'party_animal') {
    const sameSpaceCount = getAliveUnfinished(state).filter(
      (r) => r.entryId !== active.entryId && r.position === active.position
    ).length;
    mod += sameSpaceCount;
  }

  // Coach: everyone on Coach's space +1
  const coachesOnSpace = getAliveUnfinished(state).filter(
    (r) => r.position === active.position && getEffectivePower(state, r) === 'coach'
  ).length;
  mod += coachesOnSpace;

  // Gunk: all other racers -1
  const oppGunks = hasAlivePower(state, 'gunk', active.entryId).length;
  mod -= oppGunks;

  const totalSteps = Math.max(0, baseSteps + mod);
  if (mod !== 0) {
    addLog(
      state,
      'info',
      `📐 主移动修正：基础 ${baseSteps} ${mod > 0 ? `+ ${mod}` : `- ${Math.abs(mod)}`} = 实际移动 ${totalSteps} 格。`
    );
  }

  moveRacerSteps(state, active.entryId, totalSteps, { isMainMove: true }, rng);

  // Rocket Scientist trips AFTER completing its doubled main move (unless already tripped/finished/eliminated)
  if (
    state.turn.rocketDoubled &&
    !isRaceFinished(state) &&
    !active.eliminated &&
    active.finishedRank === null &&
    !active.tripped
  ) {
    active.tripped = true;
  }

  if (isRaceFinished(state)) return;

  // If Suckerfish prompt queued during movement, resolve prompts before ending turn!
  if (state.pendingPrompts.length > 0) {
    state.turn.subPhase = 'RESOLVING_PROMPT';
    state.continuation = { type: 'AFTER_SUCKERFISH', nextTurnCleanup: true };
    return;
  }

  finishTurnAndAdvance(state, rng);
}

function finishTurnAndAdvance(state: GameState, rng: RngFn) {
  if (!state.turn || isRaceFinished(state)) return;
  const active = state.activeRacers.find((r) => r.entryId === state.turn!.activeEntryId);

  // Heckler check: fires ONCE per turn end! (Guard with preMoveDone.hecklerChecked
  // so resolving a Suckerfish prompt queued by Heckler's move doesn't re-trigger Heckler infinitely!)
  if (active && !active.eliminated && !state.turn.preMoveDone.hecklerChecked) {
    state.turn.preMoveDone.hecklerChecked = true;
    const movedDist = Math.abs(active.position - state.turn.turnStartPos);
    if (movedDist <= 1) {
      const hecklers = sortByPriority(state, hasAlivePower(state, 'heckler', active.entryId));
      for (const hk of hecklers) {
        if (isRaceFinished(state)) break;
        addLog(
          state,
          'power',
          `📣 ${entryLabel(state, active)} 本回合净位移仅 ${movedDist} 格，${entryLabel(state, hk)} 触发【幸灾乐祸】前进 2 格！`
        );
        moveRacerSteps(state, hk.entryId, 2, { isMainMove: false }, rng);
        if (!isRaceFinished(state)) notifyPowerTriggered(state, hk.entryId, rng);
      }
    }
  }

  if (isRaceFinished(state)) return;

  if (state.pendingPrompts.length > 0) {
    state.turn.subPhase = 'RESOLVING_PROMPT';
    state.continuation = { type: 'AFTER_SUCKERFISH', nextTurnCleanup: true };
    return;
  }

  // Determine next turn
  if (state.turn.extraTurnGranted && active && !active.eliminated && active.finishedRank === null) {
    addLog(state, 'power', `🧠 ${entryLabel(state, active)} 获得额外回合！`);
  } else if (state.turn.skipperNextEntryId) {
    const skipperIdx = state.turn.turnOrder.indexOf(state.turn.skipperNextEntryId);
    if (skipperIdx !== -1) {
      state.turn.turnIndex = skipperIdx;
    } else {
      state.turn.turnIndex = (state.turn.turnIndex + 1) % state.turn.turnOrder.length;
    }
  } else {
    state.turn.turnIndex = (state.turn.turnIndex + 1) % state.turn.turnOrder.length;
  }

  startCurrentTurn(state, rng);
}

function resumeContinuation(state: GameState, rng: RngFn) {
  if (state.pendingPrompts.length > 0 || isRaceFinished(state)) return;
  const cont = state.continuation;
  state.continuation = null;
  if (!cont) return;

  if (cont.type === 'START_RACE_AFTER_BEFORE_PROMPTS') {
    beginRacingLoop(state, rng);
  } else if (cont.type === 'CONTINUE_BEFORE_MAIN_MOVE') {
    continueBeforeMainMove(state, cont.entryId, rng);
  } else if (cont.type === 'AFTER_SUCKERFISH') {
    finishTurnAndAdvance(state, rng);
  }
}

// ==========================================
// Main Intent Dispatcher (Authoritative)
// ==========================================

export function applyIntent(
  currentState: GameState,
  playerId: string,
  intent: GameIntent,
  rng: RngFn = Math.random
): { state: GameState; error?: string } {
  return withLoopGuard(() => applyIntentInner(currentState, playerId, intent, rng));
}

function applyIntentInner(
  currentState: GameState,
  playerId: string,
  intent: GameIntent,
  rng: RngFn = Math.random
): { state: GameState; error?: string } {
  const state = cloneState(currentState);
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return { state: currentState, error: '无效的玩家身份。' };
  }

  switch (intent.type) {
    case 'ADD_BOT': {
      if (!player.isHost) return { state: currentState, error: '只有房主可以添加人机。' };
      if (state.phase !== 'LOBBY') return { state: currentState, error: '只能在等待大厅添加人机。' };
      if (state.players.length >= 6) return { state: currentState, error: '房间人数已满（最多 6 人）。' };
      const botNumber = state.players.filter((p) => p.isBot).length + 1;
      const existingNames = new Set(state.players.map((p) => p.name));
      let idx = botNumber;
      while (existingNames.has(`🤖 人机 ${idx}`)) idx += 1;
      const botId = nextId('bot');
      const color = PLAYER_COLORS[state.players.length % PLAYER_COLORS.length];
      state.players.push({
        id: botId,
        name: `🤖 人机 ${idx}`,
        color,
        isHost: false,
        isBot: true,
        connected: true,
        clientToken: `bot_tok_${botId}`,
        roster: [],
        usedRacers: [],
        chips: { gold: [], silver: [], bronze1: 0, bronze3: 0 },
      });
      addLog(state, 'system', `🤖 人机 ${idx} 加入了房间。`);
      return { state };
    }

    case 'REMOVE_BOT': {
      if (!player.isHost) return { state: currentState, error: '只有房主可以移除人机。' };
      if (state.phase !== 'LOBBY') return { state: currentState, error: '只能在等待大厅移除人机。' };
      const targetIdx = state.players.findIndex((p) => p.id === intent.playerId && p.isBot);
      if (targetIdx === -1) return { state: currentState, error: '未找到该人机玩家。' };
      const [removed] = state.players.splice(targetIdx, 1);
      addLog(state, 'system', `${removed.name} 已被移出房间。`);
      return { state };
    }

    case 'START_GAME': {
      if (!player.isHost) return { state: currentState, error: '只有房主可以开始游戏。' };
      if (state.phase !== 'LOBBY') return { state: currentState, error: '当前不在大厅阶段。' };
      if (state.players.length < 2) return { state: currentState, error: '至少需要 2 名玩家才能开局。' };
      if (intent.settings) {
        state.settings = { ...state.settings, ...intent.settings };
      }
      setupSnakeDraft(state, rng);
      return { state };
    }

    case 'DRAFT_PICK': {
      if (state.phase !== 'DRAFT') return { state: currentState, error: '当前不在选秀阶段。' };
      const expectedPlayerId = state.draftSequence[state.draftStep];
      if (expectedPlayerId !== playerId) return { state: currentState, error: '还没轮到你选秀。' };
      const poolIdx = state.draftPool.indexOf(intent.racerId);
      if (poolIdx === -1) return { state: currentState, error: '该角色不在当前候选池中。' };

      state.draftPool.splice(poolIdx, 1);
      player.roster.push(intent.racerId);
      state.draftStep += 1;
      addLog(state, 'info', `${player.name} 选中了 ${racerName(intent.racerId)}。`);

      if (state.draftStep >= state.draftSequence.length) {
        // Put remaining pool cards back into unusedDeck for Egg
        state.unusedDeck = shuffle([...state.unusedDeck, ...state.draftPool], rng);
        state.draftPool = [];
        enterBlindPickPhase(state);
      }
      return { state };
    }

    case 'BLIND_PICK': {
      if (state.phase !== 'BLIND_PICK') return { state: currentState, error: '当前不在盲选阶段。' };
      const needed = state.players.length === 2 ? 2 : 1;
      if (intent.racerIds.length !== needed) {
        return { state: currentState, error: `本局需要选择 ${needed} 名未上场选手。` };
      }
      const unique = new Set(intent.racerIds);
      if (unique.size !== needed) return { state: currentState, error: '不能重复选择同一名选手。' };
      for (const rid of intent.racerIds) {
        if (!player.roster.includes(rid) || player.usedRacers.includes(rid)) {
          return { state: currentState, error: '只能选择自己战队中尚未出战的选手。' };
        }
      }

      state.blindPicks[playerId] = [...intent.racerIds];
      addLog(state, 'info', `🔒 ${player.name} 已锁定本场出战选手。`);

      const allReady = state.players.every((p) => (state.blindPicks[p.id]?.length ?? 0) === needed);
      if (allReady) {
        revealBlindPicksAndStartBeforeRace(state, rng);
      }
      return { state };
    }

    case 'ROLL_DICE': {
      if (state.phase !== 'RACING' || !state.turn || state.turn.subPhase !== 'AWAIT_ROLL') {
        return { state: currentState, error: '当前无法掷骰。' };
      }
      const active = state.activeRacers.find((r) => r.entryId === state.turn!.activeEntryId);
      if (!active || active.playerId !== playerId) {
        return { state: currentState, error: '不是你的行动回合。' };
      }
      const dieRoll = rollDie(rng);
      addLog(state, 'roll', `🎲 ${entryLabel(state, active)} 掷出了 ${dieRoll}！`);
      handleMainRoll(state, active, dieRoll, rng);
      return { state };
    }

    case 'USE_LEGS_MOVE': {
      if (state.phase !== 'RACING' || !state.turn || state.turn.subPhase !== 'AWAIT_ROLL') {
        return { state: currentState, error: '当前无法发动大长腿。' };
      }
      const active = state.activeRacers.find((r) => r.entryId === state.turn!.activeEntryId);
      if (!active || active.playerId !== playerId || getEffectivePower(state, active) !== 'legs') {
        return { state: currentState, error: '只有大长腿在自己回合可放弃掷骰走 5 格。' };
      }
      addLog(state, 'power', `🦵 ${entryLabel(state, active)} 发动【稳健慢跑】，放弃掷骰稳定前进 5 格！`);
      moveRacerSteps(state, active.entryId, 5, { isMainMove: true }, rng);
      if (!isRaceFinished(state)) notifyPowerTriggered(state, active.entryId, rng);
      if (!isRaceFinished(state) && state.pendingPrompts.length === 0) {
        finishTurnAndAdvance(state, rng);
      } else if (!isRaceFinished(state) && state.pendingPrompts.length > 0) {
        state.turn.subPhase = 'RESOLVING_PROMPT';
        state.continuation = { type: 'AFTER_SUCKERFISH', nextTurnCleanup: true };
      }
      return { state };
    }

    case 'USE_FLIP_FLOP': {
      if (state.phase !== 'RACING' || !state.turn || state.turn.subPhase !== 'AWAIT_ROLL') {
        return { state: currentState, error: '当前无法发动时空换位。' };
      }
      const active = state.activeRacers.find((r) => r.entryId === state.turn!.activeEntryId);
      if (!active || active.playerId !== playerId || getEffectivePower(state, active) !== 'flip_flop') {
        return { state: currentState, error: '只有人字拖可放弃掷骰换位。' };
      }
      const targets = getAliveUnfinished(state)
        .filter((r) => r.entryId !== active.entryId)
        .map((r) => r.entryId);
      if (targets.length === 0) return { state: currentState, error: '没有可换位的目标。' };

      state.turn.subPhase = 'RESOLVING_PROMPT';
      state.pendingPrompts.push({
        id: nextId('prompt'),
        type: 'FLIP_FLOP_PICK',
        playerId: active.playerId,
        entryId: active.entryId,
        targets,
      });
      return { state };
    }

    case 'RESOLVE_PROMPT': {
      const prompt = state.pendingPrompts[0];
      if (!prompt || prompt.id !== intent.promptId) {
        return { state: currentState, error: '交互请求已过期或不存在。' };
      }
      if (prompt.playerId !== playerId) {
        return { state: currentState, error: '这不是需要你处理的交互。' };
      }

      state.pendingPrompts.shift();
      const err = applyPromptResolution(state, prompt, intent.choice, rng);
      if (err) {
        return { state: currentState, error: err };
      }

      if (state.pendingPrompts.length === 0 && !isRaceFinished(state)) {
        resumeContinuation(state, rng);
      }
      return { state };
    }

    case 'FORCE_SKIP_PROMPT': {
      if (!player.isHost) return { state: currentState, error: '只有房主可以强制跳过超时等待。' };
      const prompt = state.pendingPrompts.shift();
      if (!prompt) return { state };
      addLog(state, 'system', `⏭️ 房主强制跳过了当前等待交互（${prompt.type}）。`);
      const err = applyPromptSkipFallback(state, prompt, rng);
      if (err) return { state: currentState, error: err };
      if (state.pendingPrompts.length === 0 && !isRaceFinished(state)) {
        resumeContinuation(state, rng);
      }
      return { state };
    }

    case 'NEXT_RACE': {
      if (!player.isHost) return { state: currentState, error: '只有房主可以进入下一场比赛。' };
      if (state.phase !== 'RACE_END') return { state: currentState, error: '当前不在赛后结算阶段。' };
      enterBlindPickPhase(state);
      return { state };
    }

    case 'RESTART_GAME': {
      if (!player.isHost) return { state: currentState, error: '只有房主可以重新开局。' };
      const resetPlayers = state.players.map((p) => ({
        ...p,
        roster: [],
        usedRacers: [],
        chips: { gold: [], silver: [], bronze1: 0, bronze3: 0 },
      }));
      const fresh = createInitialState(state.roomId, {
        id: state.players[0].id,
        name: state.players[0].name,
        clientToken: state.players[0].clientToken,
      });
      fresh.players = resetPlayers;
      fresh.settings = state.settings;
      addLog(fresh, 'system', '🔄 房主已重置房间，准备开始新一局！');
      return { state: fresh };
    }

    default:
      return { state: currentState, error: '未知操作。' };
  }
}

function applyPromptResolution(
  state: GameState,
  prompt: PendingPrompt,
  choice: unknown,
  rng: RngFn
): string | null {
  switch (prompt.type) {
    case 'EGG_PICK': {
      const picked = choice as RacerId;
      if (!prompt.options.includes(picked)) return '所选孵化角色无效。';
      const racer = state.activeRacers.find((r) => r.entryId === prompt.entryId);
      if (racer) {
        racer.effectiveRacerId = picked;
        addLog(state, 'power', `🥚 ${entryLabel(state, racer)} 破壳孵化成了 ${racerName(picked)}！`);
        if (picked === 'sisyphus') {
          racer.sisyphusChips = 4;
          addLog(state, 'power', `🪨 孵化为西西弗斯，先拿 4 枚 1 分筹码！`);
        }
      }
      return null;
    }

    case 'TWIN_PICK': {
      const picked = choice as RacerId | null;
      const racer = state.activeRacers.find((r) => r.entryId === prompt.entryId);
      if (racer && picked && prompt.options.includes(picked)) {
        racer.effectiveRacerId = picked;
        addLog(state, 'power', `👯 ${entryLabel(state, racer)} 选择复刻前冠军 ${racerName(picked)} 的技能！`);
        if (picked === 'sisyphus') {
          racer.sisyphusChips = 4;
        }
      }
      return null;
    }

    case 'COPYCAT_TIE_PICK': {
      const pickedEntryId = choice as string;
      const cand = prompt.candidates.find((c) => c.entryId === pickedEntryId);
      const racer = state.activeRacers.find((r) => r.entryId === prompt.entryId);
      if (racer && cand) {
        racer.copiedRacerId = cand.racerId === 'copycat' ? undefined : cand.racerId;
        if (racer.copiedRacerId) {
          addLog(
            state,
            'power',
            `🐱 ${entryLabel(state, racer)} 发动【照猫画虎】，选择复制 ${racerName(racer.copiedRacerId)} 的技能！`
          );
        }
      }
      return null;
    }

    case 'MASTERMIND_PREDICT': {
      const targetId = choice as string;
      if (!prompt.candidates.includes(targetId)) return '请选择有效的预测对象。';
      const racer = state.activeRacers.find((r) => r.entryId === prompt.entryId);
      if (racer) {
        racer.mastermindPrediction = targetId;
        addLog(state, 'power', `🕵️ ${entryLabel(state, racer)} 已暗中写下本场冠军预测！`);
      }
      return null;
    }

    case 'GENIUS_PREDICT': {
      const num = choice as number | null;
      if (state.turn && num !== null && num >= 1 && num <= 6) {
        state.turn.geniusPrediction = num;
        addLog(state, 'power', `🧠 ${entryLabel(state, state.activeRacers.find((r) => r.entryId === prompt.entryId)!)} 预测骰子点数为 ${num}！`);
      }
      return null;
    }

    case 'CHEERLEADER_ASK': {
      const activate = Boolean(choice);
      const cheer = state.activeRacers.find((r) => r.entryId === prompt.entryId);
      if (activate && cheer) {
        addLog(state, 'power', `📣 ${entryLabel(state, cheer)} 发动【加油打气】！`);
        const lasts = sortByPriority(
          state,
          prompt.lastPlaceEntryIds
            .map((id) => state.activeRacers.find((r) => r.entryId === id))
            .filter((r): r is ActiveRacer => Boolean(r && !r.eliminated && r.finishedRank === null))
        );
        for (const l of lasts) {
          if (isRaceFinished(state)) break;
          moveRacerSteps(state, l.entryId, 2, { isMainMove: false }, rng);
        }
        if (!isRaceFinished(state) && cheer.finishedRank === null) {
          moveRacerSteps(state, cheer.entryId, 1, { isMainMove: false }, rng);
        }
        if (!isRaceFinished(state)) notifyPowerTriggered(state, cheer.entryId, rng);
      }
      return null;
    }

    case 'HYPNOTIST_PICK': {
      const targetId = choice as string | null;
      const hyp = state.activeRacers.find((r) => r.entryId === prompt.entryId);
      if (hyp && targetId && prompt.targets.includes(targetId)) {
        const target = state.activeRacers.find((r) => r.entryId === targetId);
        if (target && !target.eliminated && target.finishedRank === null) {
          addLog(
            state,
            'power',
            `🌀 ${entryLabel(state, hyp)} 发动【催眠召唤】，将 ${entryLabel(state, target)} 传送到第 ${hyp.position} 格！`
          );
          warpRacerTo(state, target.entryId, hyp.position, rng);
          if (!isRaceFinished(state)) notifyPowerTriggered(state, hyp.entryId, rng);
        }
      }
      return null;
    }

    case 'THIRD_WHEEL_PICK': {
      const targetSpace = choice as number | null;
      const tw = state.activeRacers.find((r) => r.entryId === prompt.entryId);
      if (tw && typeof targetSpace === 'number' && prompt.spaces.includes(targetSpace)) {
        addLog(
          state,
          'power',
          `🚲 ${entryLabel(state, tw)} 发动【强势插足】，直接传送到第 ${targetSpace} 格！`
        );
        warpRacerTo(state, tw.entryId, targetSpace, rng);
        if (!isRaceFinished(state)) notifyPowerTriggered(state, tw.entryId, rng);
      }
      return null;
    }

    case 'FLIP_FLOP_PICK': {
      const targetId = choice as string;
      if (!prompt.targets.includes(targetId)) return '无效的换位目标。';
      const ff = state.activeRacers.find((r) => r.entryId === prompt.entryId);
      const target = state.activeRacers.find((r) => r.entryId === targetId);
      if (ff && target && state.turn) {
        const posA = ff.position;
        const posB = target.position;
        ff.position = posB;
        target.position = posA;
        addLog(
          state,
          'power',
          `🩴 ${entryLabel(state, ff)} 发动【时空换位】，与 ${entryLabel(state, target)} 互换位置（${posA} ⇄ ${posB}）！`
        );
        // Trigger special track spaces & stop effects for both swapped racers BEFORE reactive powers (Scoocher)
        if (posB > 0 && posB < TRACKS[state.trackSide].length && state.powerTriggerDepth < 8 && !ff.eliminated && ff.finishedRank === null && !isRaceFinished(state)) {
          state.powerTriggerDepth += 1;
          handleSpaceAndStopInteractions(state, ff, posA, true, false, rng);
          state.powerTriggerDepth -= 1;
        }
        if (posA !== posB && posA > 0 && posA < TRACKS[state.trackSide].length && state.powerTriggerDepth < 8 && !target.eliminated && target.finishedRank === null && !isRaceFinished(state)) {
          state.powerTriggerDepth += 1;
          handleSpaceAndStopInteractions(state, target, posB, true, false, rng);
          state.powerTriggerDepth -= 1;
        }
        if (!isRaceFinished(state)) notifyPowerTriggered(state, ff.entryId, rng);
        enforceHugeBaby(state, rng);
        syncCopycatDynamic(state);
        finishTurnAndAdvance(state, rng);
      }
      return null;
    }

    case 'POST_ROLL_DECISION': {
      const action = choice as 'ACCEPT' | 'REROLL' | 'ALCHEMIST' | 'ROCKET_DOUBLE';
      const active = state.activeRacers.find((r) => r.entryId === prompt.entryId);
      if (!active || !state.turn) return '回合状态异常。';

      if (action === 'REROLL') {
        if (!prompt.canReroll) return '当前无法重掷。';
        state.turn.rerollsUsed += 1;
        const power = getEffectivePower(state, active);
        // Official CMYK rule: Dicemonger moves +1 whenever ANY other racer rerolls (including Magician)
        const dicemongers = sortByPriority(state, hasAlivePower(state, 'dicemonger', active.entryId));
        if (dicemongers.length > 0) {
          for (const dm of dicemongers) {
            if (isRaceFinished(state)) break;
            addLog(state, 'power', `🎲 ${entryLabel(state, dm)} 触发【改骰交易】，因对手重掷前进 1 格！`);
            moveRacerSteps(state, dm.entryId, 1, { isMainMove: false }, rng);
            if (!isRaceFinished(state)) notifyPowerTriggered(state, dm.entryId, rng);
          }
        }
        if (power === 'magician') {
          notifyPowerTriggered(state, active.entryId, rng);
        }
        if (isRaceFinished(state)) return null;
        const newRoll = rollDie(rng);
        addLog(state, 'roll', `🎲 ${entryLabel(state, active)} 重掷出了 ${newRoll}！`);
        handleMainRoll(state, active, newRoll, rng);
        return null;
      }

      if (action === 'ALCHEMIST') {
        if (!prompt.canAlchemist) return '当前无法发动炼金术士。';
        state.turn.alchemistUsed = true;
        addLog(state, 'power', `⚗️ ${entryLabel(state, active)} 发动【点石成步】，将点数 ${prompt.dieRoll} 转化为 4 格！`);
        notifyPowerTriggered(state, active.entryId, rng);
        resolveFinalMainRoll(state, active, prompt.dieRoll, rng);
        return null;
      }

      if (action === 'ROCKET_DOUBLE') {
        if (!prompt.canRocketDouble) return '当前无法发动火箭翻倍。';
        state.turn.rocketDoubled = true;
        addLog(state, 'power', `🚀 ${entryLabel(state, active)} 发动【超载升空】，点数翻倍为 ${prompt.dieRoll * 2}（之后将摔倒）！`);
        notifyPowerTriggered(state, active.entryId, rng);
        resolveFinalMainRoll(state, active, prompt.dieRoll, rng);
        return null;
      }

      resolveFinalMainRoll(state, active, prompt.dieRoll, rng);
      return null;
    }

    case 'SUCKERFISH_FOLLOW': {
      const follow = Boolean(choice);
      const sf = state.activeRacers.find((r) => r.entryId === prompt.entryId);
      const leader = state.activeRacers.find((r) => r.entryId === prompt.leaderEntryId);
      if (follow && sf && !sf.eliminated && sf.finishedRank === null && leader) {
        const dest = leader.finishedRank !== null ? TRACKS[state.trackSide].length : leader.position;
        addLog(
          state,
          'power',
          `🐟 ${entryLabel(state, sf)} 发动【吸附搭车】，紧跟着 ${entryLabel(state, leader)} 移动到第 ${dest} 格！`
        );
        // Suckerfish MOVES (not teleports!) to the leader's position, so it hops space-by-space and
        // respects passing powers (e.g. Banana). Fire its Scoocher reaction BEFORE stop-space triggers
        // (e.g. Romantic) so chains alternate cleanly: [Suckerfish -> Scoocher] -> [Romantic -> Scoocher]!
        const delta = dest - sf.position;
        if (delta !== 0) {
          moveRacerSteps(state, sf.entryId, delta, { isMainMove: false }, rng, () => {
            notifyPowerTriggered(state, sf.entryId, rng);
          });
        } else {
          notifyPowerTriggered(state, sf.entryId, rng);
        }
      }
      return null;
    }
  }
}

function applyPromptSkipFallback(state: GameState, prompt: PendingPrompt, rng: RngFn): string | null {
  switch (prompt.type) {
    case 'EGG_PICK':
    case 'TWIN_PICK':
      return applyPromptResolution(state, prompt, prompt.options[0], rng);
    case 'MASTERMIND_PREDICT':
      return applyPromptResolution(state, prompt, prompt.candidates[0], rng);
    case 'COPYCAT_TIE_PICK':
      return applyPromptResolution(state, prompt, prompt.candidates[0].entryId, rng);
    case 'FLIP_FLOP_PICK':
      return applyPromptResolution(state, prompt, prompt.targets[0], rng);
    case 'POST_ROLL_DECISION':
      return applyPromptResolution(state, prompt, 'ACCEPT', rng);
    default:
      return applyPromptResolution(state, prompt, null, rng);
  }
}
