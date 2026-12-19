import { describe, expect, it } from 'vitest';
import { getNextBotAction } from './bot';
import { applyIntent, createInitialState } from './engine';

describe('AI Bot engine', () => {
  it('can add/remove bots in lobby and complete a full 4-bot race without errors', () => {
    let state = createInitialState('BOT-TEST', {
      id: 'p1',
      name: '人机房主',
      clientToken: 't_host',
    });
    state.players[0].isBot = true;

    // Add 3 bots, remove 1, re-add 1 -> 4 total bots
    state = applyIntent(state, 'p1', { type: 'ADD_BOT' }).state;
    state = applyIntent(state, 'p1', { type: 'ADD_BOT' }).state;
    state = applyIntent(state, 'p1', { type: 'ADD_BOT' }).state;
    expect(state.players).toHaveLength(4);

    const botToRemove = state.players[2].id;
    state = applyIntent(state, 'p1', { type: 'REMOVE_BOT', playerId: botToRemove }).state;
    expect(state.players).toHaveLength(3);

    state = applyIntent(state, 'p1', { type: 'ADD_BOT' }).state;
    expect(state.players).toHaveLength(4);

    // Start game and let bots drive all the way through DRAFT -> BLIND_PICK -> RACING -> RACE_END
    state = applyIntent(state, 'p1', { type: 'START_GAME' }).state;

    // Deterministic pseudo-random generator
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    let safety = 0;
    while (state.phase !== 'RACE_END' && state.phase !== 'GAME_OVER' && safety < 500) {
      const action = getNextBotAction(state, rng);
      expect(action, `Bot stalled at phase=${state.phase} step=${safety}`).not.toBeNull();
      const res = applyIntent(state, action!.playerId, action!.intent, rng);
      expect(res.error).toBeUndefined();
      state = res.state;
      safety += 1;
    }

    expect(state.phase).toBe('RACE_END');
    expect(state.raceHistory).toHaveLength(1);
    expect(state.raceHistory[0].firstRacerId).not.toBeNull();
  });
});
