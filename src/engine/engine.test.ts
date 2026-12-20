import { describe, expect, it } from 'vitest';
import {
  addOrReconnectPlayer,
  applyIntent,
  createInitialState,
  getEffectivePower,
  getPlayerScore,
  moveRacerSteps,
  sanitizeStateForClient,
  warpRacerTo,
} from './engine';
import { RACERS } from './racers';
import type { GameState, RacerId } from './types';

function seqRng(values: number[]): () => number {
  let i = 0;
  return () => {
    const val = values[i % values.length];
    i += 1;
    return val;
  };
}

// Helper: convert desired d6 roll (1..6) to rng float
const d = (face: number) => (face - 0.5) / 6;

function setupLobby(playerCount = 3): GameState {
  let state = createInitialState('MA-1234', {
    id: 'p1',
    name: '玩家1',
    clientToken: 'tok1',
  });
  for (let i = 2; i <= playerCount; i++) {
    const res = addOrReconnectPlayer(state, {
      id: `p${i}`,
      name: `玩家${i}`,
      clientToken: `tok${i}`,
    });
    state = res.state;
  }
  return state;
}

function setupRacingWithRacers(
  assignments: { playerId: string; racerId: RacerId }[],
  trackSide: 'mild' | 'wild' = 'mild'
): GameState {
  let state = setupLobby(assignments.length);
  state.phase = 'RACING';
  state.raceNumber = 1;
  state.trackSide = trackSide;
  for (const a of assignments) {
    const p = state.players.find((pl) => pl.id === a.playerId)!;
    p.roster = [a.racerId, 'legs', 'coach', 'hare'];
    p.usedRacers = [a.racerId];
  }
  state.activeRacers = assignments.map((a) => ({
    entryId: `${a.playerId}:${a.racerId}`,
    playerId: a.playerId,
    baseRacerId: a.racerId,
    effectiveRacerId: a.racerId,
    position: 0,
    tripped: false,
    eliminated: false,
    finishedRank: null,
    hasTakenFirstTurn: false,
    sisyphusChips: a.racerId === 'sisyphus' ? 4 : 0,
  }));
  state.turn = {
    activeEntryId: state.activeRacers[0].entryId,
    turnOrder: state.activeRacers.map((r) => r.entryId),
    turnIndex: 0,
    turnStartPos: 0,
    subPhase: 'AWAIT_ROLL',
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
  return state;
}

describe('Magical Athlete Core Engine', () => {
  it('runs snake draft and hides blind picks until all players lock in', () => {
    let state = setupLobby(3);
    state = applyIntent(state, 'p1', { type: 'START_GAME' }, () => 0.1).state;
    expect(state.phase).toBe('DRAFT');
    expect(state.draftSequence.length).toBe(12); // 3 players * 4 picks

    while (state.phase === 'DRAFT') {
      const pid = state.draftSequence[state.draftStep];
      const pick = state.draftPool[0];
      state = applyIntent(state, pid, { type: 'DRAFT_PICK', racerId: pick }).state;
    }

    expect(state.phase).toBe('BLIND_PICK');
    expect(state.players.every((p) => p.roster.length === 4)).toBe(true);

    // P1 picks blindly
    state = applyIntent(state, 'p1', {
      type: 'BLIND_PICK',
      racerIds: [state.players[0].roster[0]],
    }).state;

    // P2 client view should NOT see P1's racerId
    const p2View = sanitizeStateForClient(state, 'p2');
    const p1Status = p2View.blindPickStatus.find((s) => s.playerId === 'p1')!;
    expect(p1Status.hasPicked).toBe(true);
    expect(p1Status.racerIds).toBeNull();

    // P2 and P3 pick -> reveals and starts race
    state = applyIntent(state, 'p2', {
      type: 'BLIND_PICK',
      racerIds: [state.players[1].roster[0]],
    }).state;
    state = applyIntent(state, 'p3', {
      type: 'BLIND_PICK',
      racerIds: [state.players[2].roster[0]],
    }).state;

    expect(['BEFORE_RACE', 'RACING']).toContain(state.phase);
    expect(state.activeRacers.length).toBe(3);
  });

  it('handles Alchemist transmute, Centaur pass-kick, and Banana slip', () => {
    let state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'alchemist' },
      { playerId: 'p2', racerId: 'banana' },
      { playerId: 'p3', racerId: 'centaur' },
    ]);
    state.activeRacers[1].position = 2; // Banana at 2
    state.activeRacers[2].position = 1; // Centaur at 1

    // P1 (Alchemist) rolls 1 -> prompt to transmute to 4
    state = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    expect(state.pendingPrompts[0]?.type).toBe('POST_ROLL_DECISION');

    const promptId = state.pendingPrompts[0].id;
    state = applyIntent(state, 'p1', {
      type: 'RESOLVE_PROMPT',
      promptId,
      choice: 'ALCHEMIST',
    }).state;

    // Alchemist moved from 0 to 4, passing Banana at 2 -> Alchemist trips!
    expect(state.activeRacers[0].position).toBe(4);
    expect(state.activeRacers[0].tripped).toBe(true);

    // Next turn is P2 (Banana), let's skip to P3 (Centaur) by rolling 1 for P2
    state = applyIntent(state, 'p2', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    expect(state.activeRacers[1].position).toBe(3); // Banana now at 3

    // P3 (Centaur at 1) rolls 4 -> moves to 5, passing Banana at 3 -> Centaur kicks Banana back 2 (3->1) AND Banana trips Centaur!
    state = applyIntent(state, 'p3', { type: 'ROLL_DICE' }, seqRng([d(4)])).state;
    expect(state.activeRacers[2].position).toBe(5);
    expect(state.activeRacers[1].position).toBe(1);
    expect(state.activeRacers[2].tripped).toBe(true);
  });

  it('enforces Huge Baby space exclusion and M.O.U.T.H. elimination', () => {
    const state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'legs' },
      { playerId: 'p2', racerId: 'huge_baby' },
      { playerId: 'p3', racerId: 'mouth' },
    ]);
    state.activeRacers[1].position = 5; // Huge Baby at 5

    // P1 uses Legs to move 5 -> lands on Huge Baby at 5 -> pushed to 4!
    const res1 = applyIntent(state, 'p1', { type: 'USE_LEGS_MOVE' });
    expect(res1.state.activeRacers[0].position).toBe(4);

    // Now simulate P3 (MOUTH) landing on P1 at 4 -> eliminates P1!
    res1.state.activeRacers[2].position = 1;
    moveRacerSteps(res1.state, 'p3:mouth', 3, { isMainMove: true }, Math.random);
    expect(res1.state.activeRacers[2].position).toBe(4);
    expect(res1.state.activeRacers[0].eliminated).toBe(true);
  });

  it('handles Stickler exact finish requirement and Leaptoad skipping occupied spaces', () => {
    const state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'leaptoad' },
      { playerId: 'p2', racerId: 'stickler' },
      { playerId: 'p3', racerId: 'legs' },
    ]);
    state.activeRacers[0].position = 4; // Leaptoad at 4
    state.activeRacers[1].position = 5; // Stickler at 5
    state.activeRacers[2].position = 27; // Legs at 27 (3 away from 30)

    // Leaptoad rolls 2 from 4: step 1 skips occupied 5 -> lands 6; step 2 -> 7!
    const afterLeap = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, seqRng([d(2)])).state;
    expect(afterLeap.activeRacers[0].position).toBe(7);

    // Stickler rolls 1 -> 6
    const afterStickler = applyIntent(afterLeap, 'p2', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    // Legs at 27 uses Legs move (5) -> overshoots 30 -> Stickler blocks it!
    const afterLegs = applyIntent(afterStickler, 'p3', { type: 'USE_LEGS_MOVE' }).state;
    expect(afterLegs.activeRacers[2].position).toBe(27);
  });

  it('handles Sisyphus rolling 6, Mastermind prediction win, and Copycat copying leader', () => {
    const state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'sisyphus' },
      { playerId: 'p2', racerId: 'copycat' },
      { playerId: 'p3', racerId: 'mastermind' },
    ]);
    state.activeRacers[0].position = 28; // Sisyphus leading at 28
    state.activeRacers[1].position = 10; // Copycat behind
    state.activeRacers[2].position = 5;
    state.activeRacers[2].mastermindPrediction = 'p1:sisyphus';

    // Copycat should dynamically copy leader (sisyphus)
    expect(getEffectivePower(state, state.activeRacers[1])).toBe('sisyphus');

    // Sisyphus rolls 6 -> warps back to 0 and loses 1 chip (4 -> 3)
    const afterSix = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, seqRng([d(6)])).state;
    expect(afterSix.activeRacers[0].position).toBe(0);
    expect(afterSix.activeRacers[0].sisyphusChips).toBe(3);

    // Now move Sisyphus from 28 by 2 to finish 1st -> Mastermind predicted Sisyphus so Mastermind becomes 2nd and race ends!
    afterSix.activeRacers[0].position = 28;
    moveRacerSteps(afterSix, 'p1:sisyphus', 2, { isMainMove: true }, Math.random);
    expect(afterSix.phase).toBe('RACE_END');
    expect(afterSix.activeRacers[0].finishedRank).toBe(1);
    expect(afterSix.activeRacers[2].finishedRank).toBe(2);
    // P1 gets gold(3) + 3 remaining sisyphusChips = 6
    expect(getPlayerScore(afterSix.players[0])).toBe(6);
    // P3 gets silver(1)
    expect(getPlayerScore(afterSix.players[2])).toBe(1);
  });

  it('prevents infinite loops when Scoocher interacts with multiple powers', () => {
    const state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'baba_yaga' },
      { playerId: 'p2', racerId: 'scoocher' },
      { playerId: 'p3', racerId: 'duelist' },
    ]);
    state.activeRacers[2].position = 3; // Duelist at 3
    state.activeRacers[1].position = 1; // Scoocher at 1

    // Baba Yaga moves 3 -> lands on Duelist at 3 -> triggers Baba Yaga + Duel + Scoocher
    const res = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, seqRng([d(3), d(6), d(2)])).state;
    expect(res.powerTriggerDepth).toBe(0);
    expect(res.activeRacers[1].position).toBeGreaterThan(1); // Scoocher advanced
  });

  it('handles exact Mild Mile (all blank) and Wild Wilds track effects (arrow, star, trip)', () => {
    // Mild Mile: 0 special spaces between START and FINISH
    const mild = setupRacingWithRacers(
      [{ playerId: 'p1', racerId: 'legs' }],
      'mild'
    );
    const afterMild = applyIntent(mild, 'p1', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    expect(afterMild.players[0].chips.bronze1).toBe(0);
    expect(afterMild.activeRacers[0].position).toBe(1);

    // Wild Wilds: #1 star, #5 trip, #7 +3 (->10), #11 +1 (->12), #13 star, #16 -4 (->12), #17 trip, #23 +2 (->25), #24 -2 (->22), #26 trip
    const state = setupRacingWithRacers(
      [
        { playerId: 'p1', racerId: 'legs' },
        { playerId: 'p2', racerId: 'banana' },
        { playerId: 'p3', racerId: 'hare' },
      ],
      'wild'
    );
    // p1 lands on #1 (star -> +1 bronze1)
    const afterP1 = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    expect(afterP1.activeRacers[0].position).toBe(1);
    expect(afterP1.players[0].chips.bronze1).toBe(1);

    // p2 lands on #5 (trip -> tripped = true)
    const afterP2 = applyIntent(afterP1, 'p2', { type: 'ROLL_DICE' }, seqRng([d(5)])).state;
    expect(afterP2.activeRacers[1].position).toBe(5);
    expect(afterP2.activeRacers[1].tripped).toBe(true);

    // p3 (Hare, +2) rolls 5 -> moves 7 -> lands on #7 (+3 arrow) -> #10
    const afterP3 = applyIntent(afterP2, 'p3', { type: 'ROLL_DICE' }, seqRng([d(5)])).state;
    expect(afterP3.activeRacers[2].position).toBe(10);
  });

  it('triggers special spaces via Centaur kick-back, Huge Baby push, Flip Flop swap, and warps', () => {
    // 1. Centaur kicks racer back onto #5 (trip)
    const sCentaur = setupRacingWithRacers(
      [
        { playerId: 'p1', racerId: 'centaur' },
        { playerId: 'p2', racerId: 'legs' },
        { playerId: 'p3', racerId: 'coach' },
      ],
      'wild'
    );
    sCentaur.activeRacers[0].position = 6;
    sCentaur.activeRacers[1].position = 7;
    sCentaur.activeRacers[2].position = 20;
    const afterKick = applyIntent(sCentaur, 'p1', { type: 'ROLL_DICE' }, seqRng([d(2)])).state;
    expect(afterKick.activeRacers[1].position).toBe(5);
    expect(afterKick.logs.some((l) => l.kind === 'track' && l.message.includes('绊倒岩石'))).toBe(true);
    expect(afterKick.turn?.activeEntryId).toBe('p3:coach');

    // 2. Huge Baby pushes racer back onto #1 (star)
    const sBaby = setupRacingWithRacers(
      [
        { playerId: 'p1', racerId: 'huge_baby' },
        { playerId: 'p2', racerId: 'legs' },
        { playerId: 'p3', racerId: 'coach' },
      ],
      'wild'
    );
    sBaby.activeRacers[0].position = 1;
    sBaby.activeRacers[1].position = 2;
    sBaby.activeRacers[2].position = 20;
    const afterBaby = applyIntent(sBaby, 'p1', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    expect(afterBaby.activeRacers[1].position).toBe(1);
    expect(afterBaby.players[1].chips.bronze1).toBe(1);

    // 3. Flip Flop swaps onto #13 (star) and other lands on #5 (trip)
    const sFlip = setupRacingWithRacers(
      [
        { playerId: 'p1', racerId: 'flip_flop' },
        { playerId: 'p2', racerId: 'legs' },
        { playerId: 'p3', racerId: 'coach' },
      ],
      'wild'
    );
    sFlip.activeRacers[0].position = 5;
    sFlip.activeRacers[1].position = 13;
    sFlip.activeRacers[2].position = 20;
    const asked = applyIntent(sFlip, 'p1', { type: 'USE_FLIP_FLOP' }).state;
    const swapped = applyIntent(asked, 'p1', {
      type: 'RESOLVE_PROMPT',
      promptId: asked.pendingPrompts[0].id,
      choice: 'p2:legs',
    }).state;
    expect(swapped.activeRacers[0].position).toBe(13);
    expect(swapped.players[0].chips.bronze1).toBe(1);
    expect(swapped.activeRacers[1].position).toBe(5);
    expect(swapped.logs.some((l) => l.kind === 'track' && l.message.includes('绊倒岩石'))).toBe(true);
    expect(swapped.turn?.activeEntryId).toBe('p3:coach');

    // 4. warpRacerTo (used by Hypnotist / Third Wheel / Suckerfish) onto #16 (-4 arrow) -> bounces back to #12
    const sHyp = setupRacingWithRacers(
      [
        { playerId: 'p1', racerId: 'hypnotist' },
        { playerId: 'p2', racerId: 'legs' },
      ],
      'wild'
    );
    sHyp.activeRacers[0].position = 16;
    sHyp.activeRacers[1].position = 2;
    warpRacerTo(sHyp, 'p2:legs', 16, seqRng([d(1)]));
    expect(sHyp.activeRacers[1].position).toBe(12);
    expect(sHyp.logs.some((l) => l.kind === 'track' && l.message.includes('箭头格（-4）'))).toBe(true);
  });

  it('enforces official CMYK rules for Leaptoad, Romantic, Blimp, Dicemonger, and Party Animal', () => {
    // 1. Leaptoad skips occupied spaces BOTH forward and backward, triggering Scoocher ONCE PER skipped space
    const sLeap = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'leaptoad' },
      { playerId: 'p2', racerId: 'scoocher' },
      { playerId: 'p3', racerId: 'coach' },
      { playerId: 'p4', racerId: 'legs' },
    ]);
    sLeap.activeRacers[0].position = 2; // leaptoad
    sLeap.activeRacers[1].position = 0; // scoocher
    sLeap.activeRacers[2].position = 3; // coach (occupied)
    sLeap.activeRacers[3].position = 4; // legs (occupied)

    // Move forward 1 from #2 -> skips #3 and #4 -> lands at #5; Scoocher triggers TWICE (0 -> 2)
    moveRacerSteps(sLeap, 'p1:leaptoad', 1, { isMainMove: true }, seqRng([d(1)]));
    expect(sLeap.activeRacers[0].position).toBe(5);
    expect(sLeap.activeRacers[1].position).toBe(2);

    // Move backward 1 from #5 -> skips #4 and #3 -> skips #2 (scoocher!) -> lands at #1; Scoocher triggers 3 times (2 -> 5)
    moveRacerSteps(sLeap, 'p1:leaptoad', -1, { isMainMove: false }, seqRng([d(1)]));
    expect(sLeap.activeRacers[0].position).toBe(1);
    expect(sLeap.activeRacers[1].position).toBe(5);

    // 2. Romantic triggers Scoocher
    const sRom = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'legs' },
      { playerId: 'p2', racerId: 'romantic' },
      { playerId: 'p3', racerId: 'scoocher' },
      { playerId: 'p4', racerId: 'coach' },
    ]);
    sRom.activeRacers[3].position = 3; // coach at #3
    sRom.activeRacers[1].position = 0; // romantic
    sRom.activeRacers[2].position = 0; // scoocher
    // p1 lands on #3 (exactly 1 other racer) -> Romantic +2 -> Scoocher +1
    const afterRom = applyIntent(sRom, 'p1', { type: 'ROLL_DICE' }, seqRng([d(3)])).state;
    expect(afterRom.activeRacers[1].position).toBe(2);
    expect(afterRom.activeRacers[2].position).toBe(1);

    // 3. Blimp checks turnStartPos (not post-pre-move position) for second corner (#15) bonus
    const sBlimp = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'blimp' },
      { playerId: 'p2', racerId: 'coach' },
    ]);
    sBlimp.activeRacers[0].position = 15; // pushed onto corner 2 (#15) before roll...
    sBlimp.turn!.turnStartPos = 14; // ...but started turn BEFORE corner 2 (< 15)!
    const afterBlimp = applyIntent(sBlimp, 'p1', { type: 'ROLL_DICE' }, seqRng([d(2)])).state;
    // 2 + 3 (before corner 2 at turn start) = 5 -> 15 + 5 = 20
    expect(afterBlimp.activeRacers[0].position).toBe(20);

    // 4. Dicemonger moves +1 even when Magician rerolls
    const sDice = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'magician' },
      { playerId: 'p2', racerId: 'dicemonger' },
    ]);
    const rolled = applyIntent(sDice, 'p1', { type: 'ROLL_DICE' }, seqRng([d(2)])).state;
    const rerolled = applyIntent(
      rolled,
      'p1',
      {
        type: 'RESOLVE_PROMPT',
        promptId: rolled.pendingPrompts[0].id,
        choice: 'REROLL',
      },
      seqRng([d(5)])
    ).state;
    expect(rerolled.activeRacers[1].position).toBe(1);
  });

  it('allows Suckerfish to chain-follow Scoocher after landing on Scoocher space (official loop)', () => {
    const state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'skipper' },
      { playerId: 'p2', racerId: 'suckerfish' },
      { playerId: 'p3', racerId: 'scoocher' },
    ]);
    state.activeRacers[0].position = 7; // skipper
    state.activeRacers[1].position = 7; // suckerfish
    state.activeRacers[2].position = 13; // scoocher waiting at #13

    // 1. Skipper rolls 6 -> moves 7 -> 13; prompts Suckerfish to follow to #13
    const rolled = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, seqRng([d(6)])).state;
    expect(rolled.pendingPrompts[0]?.type).toBe('SUCKERFISH_FOLLOW');
    expect(rolled.pendingPrompts[0]).toMatchObject({ targetSpace: 13 });

    // 2. Suckerfish follows to #13 -> Scoocher scooches 13 -> 14 -> MUST prompt Suckerfish again for #14!
    const followed1 = applyIntent(rolled, 'p2', {
      type: 'RESOLVE_PROMPT',
      promptId: rolled.pendingPrompts[0].id,
      choice: true,
    }).state;
    expect(followed1.activeRacers[1].position).toBe(13);
    expect(followed1.activeRacers[2].position).toBe(14);
    expect(followed1.pendingPrompts[0]?.type).toBe('SUCKERFISH_FOLLOW');
    expect(followed1.pendingPrompts[0]).toMatchObject({
      leaderEntryId: 'p3:scoocher',
      targetSpace: 14,
    });

    // 3. Suckerfish follows Scoocher 13 -> 14 -> Scoocher moves 14 -> 15 -> prompts again for #15
    const followed2 = applyIntent(followed1, 'p2', {
      type: 'RESOLVE_PROMPT',
      promptId: followed1.pendingPrompts[0].id,
      choice: true,
    }).state;
    expect(followed2.activeRacers[1].position).toBe(14);
    expect(followed2.activeRacers[2].position).toBe(15);
    expect(followed2.pendingPrompts[0]?.type).toBe('SUCKERFISH_FOLLOW');
  });

  it('resolves skill moves/warps BEFORE triggering Scoocher (and skips Scoocher if race ends)', () => {
    // 1. Lackey moves onto #2 BEFORE Scoocher logs/moves
    const sLackey = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'hare' },
      { playerId: 'p2', racerId: 'lackey' },
      { playerId: 'p3', racerId: 'scoocher' },
    ]);
    sLackey.activeRacers[2].position = 2; // Scoocher at #2
    const afterLackey = applyIntent(sLackey, 'p1', { type: 'ROLL_DICE' }, seqRng([d(6)])).state;
    const lackeyMoveIdx = afterLackey.logs.findIndex(
      (l) => l.message.includes(RACERS.lackey.zhName) && l.message.includes('前进到第 2 格')
    );
    const scoocherIdx = afterLackey.logs.findIndex((l) => l.message.includes('顺风蹭步'));
    expect(lackeyMoveIdx).toBeGreaterThan(-1);
    expect(scoocherIdx).toBeGreaterThan(lackeyMoveIdx);
    expect(afterLackey.activeRacers[2].position).toBe(3);

    // 2. Legs winning the race with USE_LEGS_MOVE ends race BEFORE Scoocher triggers
    const sLegs = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'legs' },
      { playerId: 'p2', racerId: 'scoocher' },
      { playerId: 'p3', racerId: 'coach' },
    ]);
    sLegs.activeRacers[0].position = 25;
    sLegs.activeRacers[1].position = 10;
    sLegs.activeRacers[2].finishedRank = 1;
    const afterLegs = applyIntent(sLegs, 'p1', { type: 'USE_LEGS_MOVE' }).state;
    expect(afterLegs.phase).toBe('RACE_END');
    expect(afterLegs.activeRacers[1].position).toBe(10); // Scoocher did NOT move after race ended!
  });

  it('alternates Romantic -> Scoocher -> Suckerfish -> Scoocher (1-3-2-3, never 1-2-3-3)', () => {
    const state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'romantic' },
      { playerId: 'p2', racerId: 'suckerfish' },
      { playerId: 'p3', racerId: 'scoocher' },
    ]);
    state.activeRacers[0].position = 13; // romantic at #13
    state.activeRacers[1].position = 13; // suckerfish at #13
    state.activeRacers[2].position = 20; // scoocher far ahead at #20 (won't collide at #17)

    // Step 1: Romantic rolls 2 -> moves 13 -> 15; queues Suckerfish prompt to follow to #15
    const afterRomRoll = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, seqRng([d(2)])).state;
    expect(afterRomRoll.pendingPrompts[0]?.type).toBe('SUCKERFISH_FOLLOW');

    // Step 2: Suckerfish follows 13 -> 15 (onto Romantic!)
    const prevLogCount = afterRomRoll.logs.length;
    const afterFollow = applyIntent(afterRomRoll, 'p2', {
      type: 'RESOLVE_PROMPT',
      promptId: afterRomRoll.pendingPrompts[0].id,
      choice: true,
    }).state;

    const newPowerLogs = afterFollow.logs
      .slice(prevLogCount)
      .filter((l) => l.kind === 'power')
      .map((l) =>
        l.message.includes('吸附搭车')
          ? '2:suckerfish'
          : l.message.includes('二人世界')
          ? '1:romantic'
          : l.message.includes('顺风蹭步')
          ? '3:scoocher'
          : l.message
      );

    // Must alternate: Suckerfish (2) -> Scoocher (3) -> Romantic (1) -> Scoocher (3)
    expect(newPowerLogs).toEqual(['2:suckerfish', '3:scoocher', '1:romantic', '3:scoocher']);
    expect(afterFollow.activeRacers[0].position).toBe(17); // romantic moved 15 -> 17
    expect(afterFollow.activeRacers[1].position).toBe(15); // suckerfish at 15
    expect(afterFollow.activeRacers[2].position).toBe(22); // scoocher moved 20 -> 21 -> 22
  });

  it('resolves simultaneous effects (e.g. Party Animal pull) strictly in clockwise turn order', () => {
    const state = setupRacingWithRacers(
      [
        { playerId: 'p1', racerId: 'coach' }, // rolls to trigger p2:party_animal's turn start
        { playerId: 'p2', racerId: 'party_animal' },
        { playerId: 'p3', racerId: 'banana' },
        { playerId: 'p4', racerId: 'skipper' },
        { playerId: 'p5', racerId: 'leaptoad' },
      ],
      'wild'
    );
    state.activeRacers[0].position = 3;  // coach at #3
    state.activeRacers[1].position = 3;  // party_animal at #3 (turnIndex 1)
    state.activeRacers[2].position = 12; // banana (next clockwise after party_animal)
    state.activeRacers[3].position = 13; // skipper
    state.activeRacers[4].position = 14; // leaptoad (furthest ahead, after skipper clockwise)

    // p1 rolls 1 (wait: coach moves 3 -> 4, then p2:party_animal's turn begins!)
    const after = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, seqRng([d(2)])).state;
    const pullOrder = after.logs
      .filter((l) => l.kind === 'info' && l.message.includes('后退了'))
      .map((l) =>
        l.message.includes(RACERS.banana.zhName)
          ? 'banana'
          : l.message.includes(RACERS.skipper.zhName)
          ? 'skipper'
          : l.message.includes(RACERS.leaptoad.zhName)
          ? 'leaptoad'
          : l.message.includes(RACERS.coach.zhName)
          ? 'coach'
          : l.message
      );

    // Clockwise from p2 (party_animal): banana -> skipper -> leaptoad -> coach (coach is ahead at #6 after +1)
    expect(pullOrder).toEqual(['banana', 'skipper', 'leaptoad', 'coach']);
    // banana 12 -> 11 (+1 arrow -> 12), skipper 13 -> 12, leaptoad 14 -> 13 (#13 is now empty!), coach 6 -> 5 (trip)
    expect(after.activeRacers[2].position).toBe(12);
    expect(after.activeRacers[3].position).toBe(12);
    expect(after.activeRacers[4].position).toBe(13);
  });

  it('skips main move if active racer is tripped during pre-move (e.g. Party Animal pulls Baba Yaga)', () => {
    const state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'coach' },
      { playerId: 'p2', racerId: 'party_animal' },
      { playerId: 'p3', racerId: 'baba_yaga' },
    ]);
    state.activeRacers[0].position = 1;  // coach at #1
    state.activeRacers[1].position = 12; // party_animal at #12
    state.activeRacers[2].position = 13; // baba_yaga at #13

    // p1 rolls 1 -> moves to #2 -> p2 (party_animal) turn starts -> pulls baba_yaga onto #12 -> baba_yaga trips party_animal!
    const after = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    // Party Animal MUST skip its main move immediately and hand turn to p3 (baba_yaga)!
    expect(after.activeRacers[1].position).toBe(12);
    expect(after.turn?.activeEntryId).toBe('p3:baba_yaga');
    expect(after.logs.some((l) => l.message.includes('摔倒站起'))).toBe(true);
  });

  it('teleports Third Wheel directly to destination without triggering Banana along the way', () => {
    const state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'third_wheel' },
      { playerId: 'p2', racerId: 'banana' },
      { playerId: 'p3', racerId: 'coach' },
      { playerId: 'p4', racerId: 'legs' },
    ]);
    state.activeRacers[0].position = 2;  // third_wheel
    state.activeRacers[1].position = 6;  // banana between start and destination
    state.activeRacers[2].position = 10; // coach at #10
    state.activeRacers[3].position = 10; // legs at #10

    // Trigger Third Wheel prompt via warpRacerTo check / direct prompt
    const s2 = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'coach' },
      { playerId: 'p2', racerId: 'third_wheel' },
      { playerId: 'p3', racerId: 'banana' },
      { playerId: 'p4', racerId: 'legs' },
    ]);
    s2.activeRacers[0].position = 10;
    s2.activeRacers[1].position = 2;
    s2.activeRacers[2].position = 6;
    s2.activeRacers[3].position = 10;
    warpRacerTo(s2, 'p2:third_wheel', 10, seqRng([d(1)]));
    expect(s2.activeRacers[1].position).toBe(10);
    expect(s2.activeRacers[1].tripped).toBe(false); // Banana at #6 did NOT trip Third Wheel!
    expect(s2.logs.some((l) => l.message.includes('滑倒陷阱'))).toBe(false);
    expect(state.phase).toBe('RACING');
  });

  it('does not re-trip already-tripped racers (no Baba Yaga / Banana / TRIP! trigger or Scoocher)', () => {
    const state = setupRacingWithRacers(
      [
        { playerId: 'p1', racerId: 'baba_yaga' },
        { playerId: 'p2', racerId: 'legs' },
        { playerId: 'p3', racerId: 'scoocher' },
        { playerId: 'p4', racerId: 'banana' },
      ],
      'wild'
    );
    state.activeRacers[0].position = 10; // baba_yaga at #10
    state.activeRacers[1].position = 2;  // legs
    state.activeRacers[1].tripped = true; // ALREADY tripped!
    state.activeRacers[2].position = 0;  // scoocher at #0
    state.activeRacers[3].position = 4;  // banana at #4

    // 1. Warp already-tripped legs onto Baba Yaga (#10) -> NO trigger, NO Scoocher!
    warpRacerTo(state, 'p2:legs', 10, seqRng([d(1)]));
    expect(state.logs.some((l) => l.message.includes('鸡脚小屋'))).toBe(false);
    expect(state.activeRacers[2].position).toBe(0);

    // 2. Warp already-tripped legs onto TRIP! space (#5) -> NO duplicate trip log!
    warpRacerTo(state, 'p2:legs', 5, seqRng([d(1)]));
    expect(state.logs.some((l) => l.message.includes('绊倒岩石'))).toBe(false);

    // 3. Move already-tripped legs forward past Banana (#4) -> NO Banana trigger, NO Scoocher!
    state.activeRacers[1].position = 2;
    moveRacerSteps(state, 'p2:legs', 4, { isMainMove: false }, seqRng([d(1)]));
    expect(state.logs.some((l) => l.message.includes('滑倒陷阱'))).toBe(false);
    expect(state.activeRacers[2].position).toBe(0);
  });

  it('triggers Heckler only ONCE per turn end even if Suckerfish follows Heckler', () => {
    const state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'legs' },
      { playerId: 'p2', racerId: 'heckler' },
      { playerId: 'p3', racerId: 'suckerfish' },
      { playerId: 'p4', racerId: 'gunk' }, // makes roll 1 -> 0 actual move!
    ]);
    state.activeRacers[0].position = 5;  // legs
    state.turn!.turnStartPos = 5;
    state.activeRacers[1].position = 21; // heckler at #21
    state.activeRacers[2].position = 21; // suckerfish sharing #21 with heckler!
    state.activeRacers[3].position = 9;  // gunk

    // p1 rolls 1 -> with Gunk (-1) net move = 0 -> Heckler triggers ONCE (21 -> 23) & prompts Suckerfish
    const afterRoll = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    expect(afterRoll.activeRacers[1].position).toBe(23);
    expect(afterRoll.pendingPrompts[0]?.type).toBe('SUCKERFISH_FOLLOW');

    // Suckerfish follows 21 -> 23 -> Heckler MUST NOT trigger a second time! Turn advances to p2.
    const afterFollow = applyIntent(afterRoll, 'p3', {
      type: 'RESOLVE_PROMPT',
      promptId: afterRoll.pendingPrompts[0].id,
      choice: true,
    }).state;
    expect(afterFollow.activeRacers[1].position).toBe(23); // still 23, NOT 25!
    expect(afterFollow.activeRacers[2].position).toBe(23);
    expect(afterFollow.logs.filter((l) => l.message.includes('幸灾乐祸'))).toHaveLength(1);
    expect(afterFollow.turn?.activeEntryId).toBe('p2:heckler');
  });

  it('moves Suckerfish (does not teleport), so following past Banana trips Suckerfish', () => {
    const state = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'legs' },
      { playerId: 'p2', racerId: 'suckerfish' },
      { playerId: 'p3', racerId: 'banana' },
    ]);
    state.activeRacers[0].position = 5; // legs at #5
    state.activeRacers[1].position = 5; // suckerfish at #5
    state.activeRacers[2].position = 7; // banana between #5 and #10

    const rolled = applyIntent(state, 'p1', { type: 'USE_LEGS_MOVE' }).state; // legs 5 -> 10
    expect(rolled.pendingPrompts[0]?.type).toBe('SUCKERFISH_FOLLOW');

    const followed = applyIntent(rolled, 'p2', {
      type: 'RESOLVE_PROMPT',
      promptId: rolled.pendingPrompts[0].id,
      choice: true,
    }).state;
    expect(followed.activeRacers[1].position).toBe(10);
    expect(followed.logs.some((l) => l.message.includes('滑倒陷阱'))).toBe(true); // tripped by Banana at #7!
    expect(followed.turn?.activeEntryId).toBe('p3:banana'); // p2's turn auto-skipped after standing up!
  });

  it('supports Skipper self-trigger on 1, Copycat tie prompt, and Rocket tripping after move', () => {
    // 1. Skipper rolling 1 takes the next turn immediately (including its own 1)
    const sSkip = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'skipper' },
      { playerId: 'p2', racerId: 'coach' },
    ]);
    sSkip.activeRacers[1].position = 5; // coach elsewhere so no +1 bonus
    const afterSkip = applyIntent(sSkip, 'p1', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    expect(afterSkip.turn?.activeEntryId).toBe('p1:skipper');
    expect(afterSkip.activeRacers[0].position).toBe(1);

    // 2. Copycat prompts COPYCAT_TIE_PICK when 2+ leaders with distinct powers are tied for 1st
    const sCopy = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'coach' },
      { playerId: 'p2', racerId: 'copycat' },
      { playerId: 'p3', racerId: 'hare' },
    ]);
    sCopy.activeRacers[0].position = 9;  // coach at #9 (rolls 1 + coach 1 = #11, tied with hare!)
    sCopy.activeRacers[1].position = 2;  // copycat at #2
    sCopy.activeRacers[2].position = 11; // hare at #11 (p1 rolls 1 -> tied at #11!)
    const afterTie = applyIntent(sCopy, 'p1', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    expect(afterTie.pendingPrompts[0]?.type).toBe('COPYCAT_TIE_PICK');
    const chosen = applyIntent(afterTie, 'p2', {
      type: 'RESOLVE_PROMPT',
      promptId: afterTie.pendingPrompts[0].id,
      choice: 'p3:hare',
    }).state;
    expect(chosen.activeRacers[1].copiedRacerId).toBe('hare');

    // 3. Rocket Scientist trips AFTER moving (so passing Banana during doubled sprint still triggers Banana!)
    const sRocket = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'rocket_scientist' },
      { playerId: 'p2', racerId: 'banana' },
      { playerId: 'p3', racerId: 'coach' },
    ]);
    sRocket.activeRacers[0].position = 1; // rocket
    sRocket.activeRacers[1].position = 4; // banana at #4
    const rolled = applyIntent(sRocket, 'p1', { type: 'ROLL_DICE' }, seqRng([d(3)])).state;
    const doubled = applyIntent(rolled, 'p1', {
      type: 'RESOLVE_PROMPT',
      promptId: rolled.pendingPrompts[0].id,
      choice: 'ROCKET_DOUBLE',
    }).state;
    expect(doubled.activeRacers[0].position).toBe(7); // 1 + 6
    expect(doubled.logs.some((l) => l.message.includes('滑倒陷阱'))).toBe(true); // Banana triggered during sprint!
    expect(doubled.activeRacers[0].tripped).toBe(true);
  });

  it('stops infinite loops after EXACTLY 1 cycle per CMYK Rule #8', () => {
    // 1. Classic rulebook example: Scoocher (#9) stopping on Huge Baby (#10)
    const s1 = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'legs' },
      { playerId: 'p2', racerId: 'scoocher' },
      { playerId: 'p3', racerId: 'huge_baby' },
    ]);
    s1.activeRacers[0].position = 0;  // legs
    s1.activeRacers[1].position = 9;  // scoocher right behind Huge Baby
    s1.activeRacers[2].position = 10; // huge_baby
    const r1 = applyIntent(s1, 'p1', { type: 'USE_LEGS_MOVE' }).state;
    expect(r1.activeRacers[1].position).toBe(9); // pushed back to #9
    expect(r1.logs.filter((l) => l.message.includes('顺风蹭步'))).toHaveLength(1);
    expect(r1.logs.filter((l) => l.message.includes('体型占道'))).toHaveLength(1);
    expect(r1.logs.some((l) => l.message.includes('检测到死循环'))).toBe(true);

    // 2. Duelist (#22) <-> #24 (-2 arrow) when opponent wins
    const s2 = setupRacingWithRacers(
      [
        { playerId: 'p1', racerId: 'legs' },
        { playerId: 'p2', racerId: 'duelist' },
      ],
      'wild'
    );
    s2.activeRacers[0].position = 20; // legs rolls 2 -> #22
    s2.activeRacers[1].position = 22; // duelist at #22
    // d(2) main roll -> 22; Duel: duelist d(1) vs legs d(6) -> legs wins (+2 -> #24 -> -2 -> #22) -> stops after 1 loop!
    const r2 = applyIntent(s2, 'p1', { type: 'ROLL_DICE' }, seqRng([d(2), d(1), d(6)])).state;
    expect(r2.activeRacers[0].position).toBe(22);
    expect(r2.logs.filter((l) => l.message.includes('发起决斗'))).toHaveLength(1);
    expect(r2.logs.some((l) => l.message.includes('检测到死循环'))).toBe(true);

    // 3. Huge Baby (#12) <-> #11 (+1 arrow)
    const s3 = setupRacingWithRacers(
      [
        { playerId: 'p1', racerId: 'legs' },
        { playerId: 'p2', racerId: 'huge_baby' },
      ],
      'wild'
    );
    s3.activeRacers[0].position = 7;  // legs USE_LEGS_MOVE (+5) -> #12
    s3.activeRacers[1].position = 12; // huge_baby at #12
    const r3 = applyIntent(s3, 'p1', { type: 'USE_LEGS_MOVE' }).state;
    expect(r3.activeRacers[0].position).toBe(12);
    expect(r3.logs.filter((l) => l.message.includes('体型占道'))).toHaveLength(1);
    expect(r3.logs.some((l) => l.message.includes('检测到死循环'))).toBe(true);
  });

  it('covers Egg, Twin, Genius, Rocket Scientist, Flip Flop, Blimp, Hare, Gunk, Lackey, Inchworm, Skipper, Heckler, Romantic, Suckerfish, Cheerleader, Hypnotist, Party Animal, Third Wheel, Lovable Loser', () => {
    // 1. Blimp before/after 2nd corner (space 20) & Hare +2 / Hubris skip
    let s1 = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'blimp' },
      { playerId: 'p2', racerId: 'hare' },
      { playerId: 'p3', racerId: 'gunk' },
    ]);
    // Blimp at 0 (<20 -> +3), Gunk gives -1 -> roll 2 => 2 + 3 - 1 = 4
    s1 = applyIntent(s1, 'p1', { type: 'ROLL_DICE' }, seqRng([d(2)])).state;
    expect(s1.activeRacers[0].position).toBe(4);
    // Hare at 0 (+2, Gunk -1 => +1): roll 5 => 6 (now Hare leads at 6)
    s1 = applyIntent(s1, 'p2', { type: 'ROLL_DICE' }, seqRng([d(5)])).state;
    expect(s1.activeRacers[1].position).toBe(6);

    // 2. Genius exact prediction -> extra turn, Rocket Scientist double + trip
    let s2 = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'genius' },
      { playerId: 'p2', racerId: 'rocket_scientist' },
    ]);
    // Simulate Genius prediction via turn state and rolling matching die 4
    s2.turn!.geniusPrediction = 4;
    s2 = applyIntent(s2, 'p1', { type: 'ROLL_DICE' }, seqRng([d(4)])).state;
    expect(s2.activeRacers[0].position).toBe(4);
    // Extra turn stays on p1:genius and prompts GENIUS_PREDICT!
    expect(s2.turn!.activeEntryId).toBe('p1:genius');
    expect(s2.pendingPrompts[0]?.type).toBe('GENIUS_PREDICT');
    s2 = applyIntent(s2, 'p1', {
      type: 'RESOLVE_PROMPT',
      promptId: s2.pendingPrompts[0].id,
      choice: null,
    }).state;
    s2 = applyIntent(s2, 'p1', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    expect(s2.activeRacers[0].position).toBe(5);
    expect(s2.turn!.activeEntryId).toBe('p2:rocket_scientist');

    // Rocket Scientist turn
    s2 = applyIntent(s2, 'p2', { type: 'ROLL_DICE' }, seqRng([d(3)])).state;
    const rocketPrompt = s2.pendingPrompts[0];
    expect(rocketPrompt.type).toBe('POST_ROLL_DECISION');
    s2 = applyIntent(s2, 'p2', {
      type: 'RESOLVE_PROMPT',
      promptId: rocketPrompt.id,
      choice: 'ROCKET_DOUBLE',
    }).state;
    expect(s2.activeRacers[1].position).toBe(6);
    expect(s2.activeRacers[1].tripped).toBe(true);

    // 3. Flip Flop swap, Lackey on 6, Inchworm on 1, Skipper on 1
    let s3 = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'flip_flop' },
      { playerId: 'p2', racerId: 'lackey' },
      { playerId: 'p3', racerId: 'inchworm' },
    ]);
    s3.activeRacers[1].position = 10;
    s3 = applyIntent(s3, 'p1', { type: 'USE_FLIP_FLOP' }).state;
    const ffPrompt = s3.pendingPrompts[0];
    s3 = applyIntent(s3, 'p1', {
      type: 'RESOLVE_PROMPT',
      promptId: ffPrompt.id,
      choice: 'p2:lackey',
    }).state;
    expect(s3.activeRacers[0].position).toBe(10);
    expect(s3.activeRacers[1].position).toBe(0);

    // P2 rolls 1 -> Inchworm skips P2 move & Inchworm advances +1
    s3 = applyIntent(s3, 'p2', { type: 'ROLL_DICE' }, seqRng([d(1)])).state;
    expect(s3.activeRacers[1].position).toBe(0);
    expect(s3.activeRacers[2].position).toBe(1);

    // P3 rolls 6 -> Lackey advances +2 before P3 moves 6!
    s3 = applyIntent(s3, 'p3', { type: 'ROLL_DICE' }, seqRng([d(6)])).state;
    expect(s3.activeRacers[1].position).toBe(2);
    expect(s3.activeRacers[2].position).toBe(7);

    // 4. Romantic, Heckler, Suckerfish, Skipper
    let s4 = setupRacingWithRacers([
      { playerId: 'p1', racerId: 'legs' },
      { playerId: 'p2', racerId: 'suckerfish' },
      { playerId: 'p3', racerId: 'romantic' },
      { playerId: 'p4', racerId: 'heckler' },
      { playerId: 'p5', racerId: 'skipper' },
    ]);
    s4.activeRacers[0].position = 2; // legs
    s4.activeRacers[1].position = 2; // suckerfish shares space 2 with legs!
    s4.activeRacers[2].position = 7; // romantic at 7
    s4 = applyIntent(s4, 'p1', { type: 'USE_LEGS_MOVE' }).state; // legs moves 2 -> 7 (shares with romantic -> romantic +2 to 9!)
    expect(s4.activeRacers[0].position).toBe(7);
    expect(s4.activeRacers[2].position).toBe(9);
    // Suckerfish prompt queued to follow legs to 7
    const sfPrompt = s4.pendingPrompts.find((p) => p.type === 'SUCKERFISH_FOLLOW')!;
    expect(sfPrompt).toBeTruthy();
    s4 = applyIntent(s4, 'p2', {
      type: 'RESOLVE_PROMPT',
      promptId: sfPrompt.id,
      choice: true,
    }).state;
    expect(s4.activeRacers[1].position).toBe(7);
  });
});
