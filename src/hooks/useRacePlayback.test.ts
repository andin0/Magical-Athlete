import { describe, expect, it } from 'vitest';
import { addOrReconnectPlayer, applyIntent, createInitialState, sanitizeStateForClient } from '../engine/engine';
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

    expect(steps.some((s) => s.kind === 'power' && s.event.racerId === 'leaptoad')).toBe(false);
    expect(steps[0].kind).toBe('dice');
    expect(steps[1]).toMatchObject({ kind: 'move', entryId: 'p1:leaptoad', to: 3, mode: 'hop' });
  });
});
