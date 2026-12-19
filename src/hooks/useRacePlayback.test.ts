import { describe, expect, it } from 'vitest';
import { addOrReconnectPlayer, applyIntent, createInitialState, sanitizeStateForClient } from '../engine/engine';
import { RACERS } from '../engine/racers';
import type { GameState } from '../engine/types';
import { parsePlaybackBatch } from './useRacePlayback';

function setupTwoRacerRace(r1: 'sisyphus' | 'leaptoad', r2: 'lackey' | 'banana'): GameState {
  let state = createInitialState('TEST', { id: 'p1', name: '玩家A', clientToken: 't1' });
  state = addOrReconnectPlayer(state, { id: 'p2', name: '玩家B', clientToken: 't2' }).state;
  state = addOrReconnectPlayer(state, { id: 'p3', name: '玩家C', clientToken: 't3' }).state;
  state.phase = 'RACING';
  state.raceNumber = 1;
  state.trackSide = 'mild';
  state.activeRacers = [
    {
      entryId: `p1:${r1}`,
      playerId: 'p1',
      baseRacerId: r1,
      effectiveRacerId: r1,
      position: r1 === 'sisyphus' ? 10 : 0,
      tripped: false,
      eliminated: false,
      finishedRank: null,
      hasTakenFirstTurn: true,
      sisyphusChips: r1 === 'sisyphus' ? 4 : 0,
    },
    {
      entryId: `p2:${r2}`,
      playerId: 'p2',
      baseRacerId: r2,
      effectiveRacerId: r2,
      position: r2 === 'banana' ? 1 : 0,
      tripped: false,
      eliminated: false,
      finishedRank: null,
      hasTakenFirstTurn: false,
      sisyphusChips: 0,
    },
    {
      entryId: 'p3:hare',
      playerId: 'p3',
      baseRacerId: 'hare',
      effectiveRacerId: 'hare',
      position: 5,
      tripped: false,
      eliminated: false,
      finishedRank: null,
      hasTakenFirstTurn: false,
      sisyphusChips: 0,
    },
  ];
  state.turn = {
    activeEntryId: `p1:${r1}`,
    turnOrder: [`p1:${r1}`, `p2:${r2}`, 'p3:hare'],
    turnIndex: 0,
    turnStartPos: r1 === 'sisyphus' ? 10 : 0,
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

describe('useRacePlayback sequence parser', () => {
  it('shows Lackey popup and move BEFORE Sisyphus popup when Sisyphus rolls a 6', () => {
    const before = setupTwoRacerRace('sisyphus', 'lackey');
    const prevCount = before.logs.length;
    const res = applyIntent(before, 'p1', { type: 'ROLL_DICE' }, () => 0.99); // rolls 6
    expect(res.error).toBeUndefined();

    const newLogs = res.state.logs.slice(prevCount);
    const view = sanitizeStateForClient(res.state, 'p1');
    const steps = parsePlaybackBatch(newLogs, view);

    const summary = steps.map((s) =>
      s.kind === 'power'
        ? `power:${s.event.racerId}:${s.event.actorPlayerName}`
        : s.kind === 'move'
        ? `move:${s.entryId}->${s.to}`
        : s.kind
    );

    expect(summary).toEqual([
      'dice',
      'power:lackey:玩家B',
      'move:p2:lackey->2',
      'power:sisyphus:玩家A',
      'move:p1:sisyphus->0',
    ]);
  });

  it('skips Leaptoad popup and only emits dice + move + subsequent non-silent power', () => {
    const before = setupTwoRacerRace('leaptoad', 'banana');
    const prevCount = before.logs.length;
    // rng = 0.25 -> roll 2; leaptoad skips occupied #1 (banana) -> lands at #3
    const res = applyIntent(before, 'p1', { type: 'ROLL_DICE' }, () => 0.25);
    expect(res.error).toBeUndefined();

    const newLogs = res.state.logs.slice(prevCount);
    const view = sanitizeStateForClient(res.state, 'p1');
    const steps = parsePlaybackBatch(newLogs, view);

    expect(steps.some((s) => s.kind === 'power' && s.event.powerName === '蛙跳越人')).toBe(false);
    expect(steps[0].kind).toBe('dice');
    expect(steps[1]).toMatchObject({ kind: 'move', entryId: 'p1:leaptoad', to: 3, mode: 'hop' });
  });

  it('attaches actual modified movement steps onto dice overlay (e.g. Blimp +3 / -1)', () => {
    // First half (pos 5 < 20): roll 1 -> actual move 4
    let firstHalf = setupTwoRacerRace('sisyphus', 'lackey');
    firstHalf.activeRacers[0].baseRacerId = 'blimp';
    firstHalf.activeRacers[0].effectiveRacerId = 'blimp';
    firstHalf.activeRacers[0].entryId = 'p1:blimp';
    firstHalf.activeRacers[0].position = 5;
    firstHalf.turn!.turnStartPos = 5;
    firstHalf.turn!.activeEntryId = 'p1:blimp';
    firstHalf.turn!.turnOrder = ['p1:blimp', 'p2:lackey', 'p3:hare'];

    const prev1 = firstHalf.logs.length;
    const res1 = applyIntent(firstHalf, 'p1', { type: 'ROLL_DICE' }, () => 0.01); // rolls 1
    expect(res1.error).toBeUndefined();
    const steps1 = parsePlaybackBatch(
      res1.state.logs.slice(prev1),
      sanitizeStateForClient(res1.state, 'p1')
    );
    expect(steps1[0]).toMatchObject({
      kind: 'dice',
      event: { value: 1, actualSteps: 4, modifierFormula: '1 + 3 = 4' },
    });

    // Second half (pos 22 >= 20): roll 2 -> actual move 1
    let secondHalf = setupTwoRacerRace('sisyphus', 'lackey');
    secondHalf.activeRacers[0].baseRacerId = 'blimp';
    secondHalf.activeRacers[0].effectiveRacerId = 'blimp';
    secondHalf.activeRacers[0].entryId = 'p1:blimp';
    secondHalf.activeRacers[0].position = 22;
    secondHalf.turn!.turnStartPos = 22;
    secondHalf.turn!.activeEntryId = 'p1:blimp';
    secondHalf.turn!.turnOrder = ['p1:blimp', 'p2:lackey', 'p3:hare'];

    const prev2 = secondHalf.logs.length;
    const res2 = applyIntent(secondHalf, 'p1', { type: 'ROLL_DICE' }, () => 0.25); // rolls 2
    expect(res2.error).toBeUndefined();
    const steps2 = parsePlaybackBatch(
      res2.state.logs.slice(prev2),
      sanitizeStateForClient(res2.state, 'p1')
    );
    expect(steps2[0]).toMatchObject({
      kind: 'dice',
      event: { value: 2, actualSteps: 1, modifierFormula: '2 - 1 = 1' },
    });
  });

  it('queues track special space popup sequentially on Wild Wilds arrow/trip/star', () => {
    const state = setupTwoRacerRace('sisyphus', 'lackey');
    state.trackSide = 'wild';
    state.activeRacers[0].baseRacerId = 'legs';
    state.activeRacers[0].effectiveRacerId = 'legs';
    state.activeRacers[0].entryId = 'p1:legs';
    state.activeRacers[0].position = 2;
    state.turn!.activeEntryId = 'p1:legs';
    state.turn!.turnOrder = ['p1:legs', 'p2:lackey', 'p3:hare'];

    // Roll 5 from #2 -> lands on #7 (+3 arrow) -> advances to #10
    const prev = state.logs.length;
    const res = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, () => 0.8); // 5
    expect(res.error).toBeUndefined();
    expect(res.state.activeRacers[0].position).toBe(10);

    const steps = parsePlaybackBatch(
      res.state.logs.slice(prev),
      sanitizeStateForClient(res.state, 'p1')
    );

    expect(steps.map((s) => (s.kind === 'power' ? `track:${s.event.powerName}` : s.kind))).toEqual([
      'dice',
      'move',
      'track:前进 3 格',
      'move',
    ]);
  });

  it('queues trip and stand-up status popups sequentially', () => {
    const state = setupTwoRacerRace('leaptoad', 'banana');
    const prev = state.logs.length;
    // Leaptoad rolls 2 -> passes Banana at #1 -> lands at #3 -> Banana trips Leaptoad
    const res = applyIntent(state, 'p1', { type: 'ROLL_DICE' }, () => 0.25);
    const steps = parsePlaybackBatch(
      res.state.logs.slice(prev),
      sanitizeStateForClient(res.state, 'p1')
    );

    const popupNames = steps
      .filter((s) => s.kind === 'power')
      .map((s) => (s.kind === 'power' ? s.event.powerName : ''));
    expect(popupNames).toEqual(['滑倒陷阱', '摔倒！']);
    const tripStep = steps.find((s) => s.kind === 'power' && s.event.powerName === '摔倒！');
    expect(tripStep).toMatchObject({
      kind: 'power',
      effectAfter: { setTripped: { entryId: 'p1:leaptoad', value: true } },
    });

    // Verify stand-up popup parsing directly from stand-up log entry
    const standSteps = parsePlaybackBatch(
      [
        {
          id: 'stand-1',
          timestamp: Date.now(),
          raceNumber: 1,
          kind: 'info',
          message: `🤕 ${RACERS.leaptoad.emoji} ${RACERS.leaptoad.zhName}(玩家A) 摔倒站起，跳过本次主移动！`,
        },
      ],
      sanitizeStateForClient(res.state, 'p1')
    );
    expect(standSteps).toHaveLength(1);
    expect(standSteps[0]).toMatchObject({
      kind: 'power',
      event: { powerName: '摔倒站起', badgeLabel: '🩹 状态结算 · 起立' },
      effectAfter: { setTripped: { entryId: 'p1:leaptoad', value: false } },
    });
  });
});
