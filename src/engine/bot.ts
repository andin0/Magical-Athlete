import { getEffectivePower } from './engine';
import { TRACKS } from './tracks';
import type { GameIntent, GameState, PendingPrompt, RacerId } from './types';

type RngFn = () => number;

/** Light heuristic preference so bots draft exciting, competitive racers with variety */
const RACER_STRENGTH: Partial<Record<RacerId, number>> = {
  scoocher: 9,
  suckerfish: 8,
  legs: 8,
  blimp: 8,
  hare: 7,
  lackey: 7,
  coach: 7,
  romantic: 7,
  centaur: 7,
  alchemist: 7,
  rocket_scientist: 7,
  magician: 7,
  flip_flop: 6,
  huge_baby: 6,
  mouth: 6,
  banana: 6,
  baba_yaga: 6,
  hypnotist: 6,
  copycat: 6,
  twin: 6,
  sisyphus: 5,
  stickler: 6,
  heckler: 6,
  party_animal: 6,
  cheerleader: 6,
  dicemonger: 6,
};

function pickWeightedRacer(options: RacerId[], rng: RngFn): RacerId {
  let best = options[0];
  let bestScore = -Infinity;
  for (const rid of options) {
    const score = (RACER_STRENGTH[rid] ?? 5) + rng() * 3.5;
    if (score > bestScore) {
      bestScore = score;
      best = rid;
    }
  }
  return best;
}

function choosePromptResponse(
  state: GameState,
  prompt: PendingPrompt,
  rng: RngFn
): unknown {
  const track = TRACKS[state.trackSide];
  const actor = state.activeRacers.find((r) => r.entryId === prompt.entryId);
  const myPos = actor?.position ?? 0;

  switch (prompt.type) {
    case 'EGG_PICK':
    case 'TWIN_PICK':
      return pickWeightedRacer(prompt.options, rng);

    case 'COPYCAT_TIE_PICK': {
      const ids = prompt.candidates.map((c) => c.racerId);
      const pickedId = pickWeightedRacer(ids, rng);
      const match = prompt.candidates.find((c) => c.racerId === pickedId);
      return match?.entryId ?? prompt.candidates[0].entryId;
    }

    case 'MASTERMIND_PREDICT': {
      let bestId = prompt.candidates[0];
      let bestScore = -Infinity;
      for (const eid of prompt.candidates) {
        const cand = state.activeRacers.find((r) => r.entryId === eid);
        if (!cand) continue;
        const score = (RACER_STRENGTH[cand.effectiveRacerId] ?? 5) + cand.position * 0.25 + rng() * 2;
        if (score > bestScore) {
          bestScore = score;
          bestId = eid;
        }
      }
      return bestId;
    }

    case 'GENIUS_PREDICT':
      return 1 + Math.floor(rng() * 6);

    case 'CHEERLEADER_ASK':
      // Cheerleader gets a free +1 move when cheering; usually beneficial unless very close to losing to last place
      return true;

    case 'HYPNOTIST_PICK': {
      // Pull the furthest-ahead opponent back to Hypnotist's space!
      let bestTarget: string | null = null;
      let maxPos = myPos;
      for (const tid of prompt.targets) {
        const t = state.activeRacers.find((r) => r.entryId === tid);
        if (t && t.position > maxPos) {
          maxPos = t.position;
          bestTarget = tid;
        }
      }
      return bestTarget;
    }

    case 'THIRD_WHEEL_PICK': {
      // Warp forward to the furthest 2-racer space ahead
      const ahead = prompt.spaces.filter((sp) => sp > myPos);
      if (ahead.length === 0) return null;
      return Math.max(...ahead);
    }

    case 'FLIP_FLOP_PICK': {
      // Swap with the furthest-ahead opponent
      let bestTarget = prompt.targets[0];
      let maxPos = -1;
      for (const tid of prompt.targets) {
        const t = state.activeRacers.find((r) => r.entryId === tid);
        if (t && t.position > maxPos) {
          maxPos = t.position;
          bestTarget = tid;
        }
      }
      return bestTarget;
    }

    case 'SUCKERFISH_FOLLOW': {
      if (prompt.targetSpace <= myPos) return false;
      const destSpace = track.spaces[prompt.targetSpace];
      // Avoid blindly jumping onto a harsh trip/backward arrow if it barely advances
      if (
        destSpace &&
        (destSpace.effect === 'trip' || (destSpace.effect === 'arrow' && (destSpace.arrowDelta ?? 0) < 0)) &&
        prompt.targetSpace - myPos <= 2
      ) {
        return false;
      }
      return true;
    }

    case 'POST_ROLL_DECISION': {
      const power = actor ? getEffectivePower(state, actor) : null;
      const distToFinish = track.length - myPos;
      const hasOpponentStickler = state.activeRacers.some(
        (r) =>
          !r.eliminated &&
          r.finishedRank === null &&
          r.entryId !== prompt.entryId &&
          getEffectivePower(state, r) === 'stickler'
      );

      // Sisyphus should desperately reroll a 6 to avoid rolling back to Start!
      if (power === 'sisyphus' && prompt.dieRoll === 6 && prompt.canReroll) {
        return 'REROLL';
      }

      // Alchemist: turn a 1 or 2 into 4 (unless 4 overshoots Stickler)
      if (prompt.canAlchemist && (!hasOpponentStickler || 4 <= distToFinish)) {
        return 'ALCHEMIST';
      }

      // Rocket Scientist: double on 4, 5, or 6 (or exact finish win!)
      if (prompt.canRocketDouble) {
        const doubled = prompt.dieRoll * 2;
        const safe = !hasOpponentStickler || doubled <= distToFinish;
        if (safe && (doubled === distToFinish || prompt.dieRoll >= 4)) {
          return 'ROCKET_DOUBLE';
        }
      }

      // Reroll low rolls (1 or 2) or Stickler overshoots
      if (prompt.canReroll) {
        if (prompt.dieRoll <= 2) return 'REROLL';
        if (hasOpponentStickler && prompt.dieRoll > distToFinish) return 'REROLL';
      }

      return 'ACCEPT';
    }
  }
}

/**
 * Returns the next action a bot player should perform, or null if it's currently a human's turn
 * (or no action is pending).
 */
export function getNextBotAction(
  state: GameState,
  rng: RngFn = Math.random
): { playerId: string; intent: GameIntent } | null {
  if (state.phase === 'LOBBY' || state.phase === 'RACE_END' || state.phase === 'GAME_OVER') {
    return null;
  }

  // 1. Snake Draft
  if (state.phase === 'DRAFT') {
    const pickerId = state.draftSequence[state.draftStep];
    if (!pickerId) return null;
    const player = state.players.find((p) => p.id === pickerId);
    if (!player?.isBot || state.draftPool.length === 0) return null;
    const picked = pickWeightedRacer(state.draftPool, rng);
    return { playerId: pickerId, intent: { type: 'DRAFT_PICK', racerId: picked } };
  }

  // 2. Blind Pick
  if (state.phase === 'BLIND_PICK') {
    const neededCount = state.players.length === 2 ? 2 : 1;
    const waitingBot = state.players.find((p) => {
      if (!p.isBot) return false;
      const picked = state.blindPicks[p.id];
      return !picked || picked.length < neededCount;
    });
    if (!waitingBot) return null;

    const unused = waitingBot.roster.filter((id) => !waitingBot.usedRacers.includes(id));
    const pool = unused.length >= neededCount ? unused : waitingBot.roster;
    const chosen: RacerId[] = [];
    const remaining = [...pool];
    while (chosen.length < neededCount && remaining.length > 0) {
      const pick = pickWeightedRacer(remaining, rng);
      chosen.push(pick);
      remaining.splice(remaining.indexOf(pick), 1);
    }
    return { playerId: waitingBot.id, intent: { type: 'BLIND_PICK', racerIds: chosen } };
  }

  // 3. Pending Prompt (before race or during turn)
  if (state.pendingPrompts.length > 0) {
    const prompt = state.pendingPrompts[0];
    const player = state.players.find((p) => p.id === prompt.playerId);
    if (!player?.isBot) return null;
    const choice = choosePromptResponse(state, prompt, rng);
    return {
      playerId: player.id,
      intent: { type: 'RESOLVE_PROMPT', promptId: prompt.id, choice },
    };
  }

  // 4. Normal Racing Turn
  if (state.phase === 'RACING' && state.turn && state.turn.subPhase === 'AWAIT_ROLL') {
    const active = state.activeRacers.find((r) => r.entryId === state.turn!.activeEntryId);
    if (!active) return null;
    const player = state.players.find((p) => p.id === active.playerId);
    if (!player?.isBot) return null;

    const power = getEffectivePower(state, active);
    const track = TRACKS[state.trackSide];
    const distToFinish = track.length - active.position;

    if (power === 'legs') {
      if (distToFinish <= 5 || rng() < 0.72) {
        return { playerId: player.id, intent: { type: 'USE_LEGS_MOVE' } };
      }
    }

    if (power === 'flip_flop') {
      const leaderPos = Math.max(
        0,
        ...state.activeRacers
          .filter((r) => !r.eliminated && r.finishedRank === null && r.entryId !== active.entryId)
          .map((r) => r.position)
      );
      if (leaderPos - active.position >= 4) {
        return { playerId: player.id, intent: { type: 'USE_FLIP_FLOP' } };
      }
    }

    return { playerId: player.id, intent: { type: 'ROLL_DICE' } };
  }

  return null;
}

/**
 * Returns a natural thinking delay (ms) so humans can comfortably watch bot turns & popups.
 */
export function getBotThinkDelayMs(state: GameState): number {
  if (state.phase === 'DRAFT' || state.phase === 'BLIND_PICK') return 650;
  if (state.pendingPrompts.length > 0) return 950;
  return 1350;
}
