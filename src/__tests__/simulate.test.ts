import { describe, expect, it } from 'vitest';
import { GamePhase } from '../core/game';
import { createAIConfig, type AIAgent, type AIDecision } from '../ai/base';
import { formatTileCode } from '../core/tileNotation';
import { buildScenarioState, type ScenarioSpec, type PlayerSpec } from '../sim/scenario';
import { formatGameLog } from '../sim/log';
import { simulateGame } from '../sim/simulate';

/**
 * Headless simulations must run the same auto-turn engine as the real
 * game, reproduce wins with score breakdowns, and stay deterministic
 * for a fixed seed.
 */

function ronScenario(): ScenarioSpec {
  const p1: PlayerSpec = { hand: '123m 456m 789m 123p 55s 4s 6s' };
  return {
    players: [{}, p1],
    currentPlayer: 1,
    turnAction: 'waiting',
    lastDiscard: '5s',
    lastDiscardPlayer: 0,
  };
}

describe('simulateGame', () => {
  it('plays a ron scenario to a scored win', async () => {
    const result = await simulateGame({ scenario: ronScenario() });

    expect(result.outcome).toEqual({ kind: 'win', winner: 1, winType: 'dianpao' });
    expect(result.state.phase).toBe(GamePhase.GAME_OVER);
    expect(result.state.winner).toBe(1);
    expect(result.state.winType).toBe('dianpao');
    expect(result.state.winScoreBreakdown).toEqual({
      total: 1,
      details: [{ name: '門清', tai: 1, type: 'menqing' }],
    });

    const types = result.events.map(e => e.type);
    expect(types).toEqual(['game-start', 'win', 'score', 'game-end']);

    const log = formatGameLog(result.events);
    expect(log).toContain('P1 win dianpao from P0');
    expect(log).toContain('P1 score +1: 門清 1');
    expect(log).toContain('game-end winner=P1');
  });

  it('plays a zimo scenario off the wall front', async () => {
    const result = await simulateGame({
      scenario: {
        players: [{ hand: '123m 456m 789m 123p 555s 6s' }],
        currentPlayer: 0,
        turnAction: 'draw',
        wall: '6s',
      },
    });

    expect(result.outcome).toEqual({ kind: 'win', winner: 0, winType: 'zimo' });
    expect(result.state.phase).toBe(GamePhase.GAME_OVER);
    expect(result.state.winScoreBreakdown!.details.map(d => d.name)).toContain('自摸');

    const draws = result.events.filter(e => e.type === 'draw');
    expect(draws).toHaveLength(1);
    expect(draws[0]).toMatchObject({ player: 0, tile: '6s', source: 'wall' });
    expect(formatGameLog(result.events)).toContain('P0 win zimo');
  });

  it('records a scripted peng and keeps playing', async () => {
    const scripted: AIAgent = {
      config: createAIConfig('hard'),
      decideDiscard: async (player) => player.hand[0],
      decideMeld: async (_player, actions): Promise<AIDecision> => {
        const hu = actions.find(a => a.type === 'hu');
        if (hu) return { action: 'meld', meldAction: hu };
        const peng = actions.find(a => a.type === 'peng');
        if (peng) return { action: 'meld', meldAction: peng };
        return { action: 'pass' };
      },
      decideSelfDrawn: async () => ({ action: 'pass' }),
      getThinkTime: () => 0,
    };

    const result = await simulateGame({
      scenario: {
        players: [
          {},
          {},
          { hand: '55p 123m 456m 789m 123s 456s 5z 6z' },
          {},
        ],
        currentPlayer: 2,
        turnAction: 'waiting',
        lastDiscard: '5p',
        lastDiscardPlayer: 1,
      },
      agents: { 2: scripted },
      seed: 11,
    });

    expect(result.outcome.kind === 'incomplete').toBe(false);
    expect(result.state.phase).toBe(GamePhase.GAME_OVER);
    expect(result.steps).toBeGreaterThan(0);

    // The scripted peng was applied and the meld survives to the end.
    const peng = result.state.players[2].melds.find(
      m => m.type === 'peng' && m.tiles.length === 3
    );
    expect(peng).toBeDefined();

    const meldEvents = result.events.filter(e => e.type === 'meld');
    expect(meldEvents).toContainEqual({
      type: 'meld',
      player: 2,
      meldType: 'peng',
      tiles: ['5p', '5p', '5p'],
      from: 1,
    });
    expect(formatGameLog(result.events)).toContain('P2 碰 [5p,5p,5p] from P1');
  });

  it('is deterministic for the same seed and differs across seeds', async () => {
    const first = await simulateGame({ seed: 42, difficulty: 'normal' });
    const second = await simulateGame({ seed: 42, difficulty: 'normal' });
    const other = await simulateGame({ seed: 43, difficulty: 'normal' });

    expect(second.events).toEqual(first.events);
    expect(second.outcome).toEqual(first.outcome);
    expect(second.steps).toBe(first.steps);

    expect(first.outcome.kind === 'incomplete').toBe(false);
    expect(first.state.phase).toBe(GamePhase.GAME_OVER);
    expect(first.steps).toBeGreaterThan(0);

    // The log must contain real turn flow, not just terminal events.
    expect(first.events.some(e => e.type === 'draw')).toBe(true);
    expect(first.events.some(e => e.type === 'discard')).toBe(true);
    expect(first.events[0].type).toBe('game-start');
    expect(first.events[first.events.length - 1].type).toBe('game-end');

    expect(other.events).not.toEqual(first.events);
  });

  it('returns an incomplete outcome when maxSteps is hit', async () => {
    const result = await simulateGame({ seed: 42, difficulty: 'normal', maxSteps: 5 });

    expect(result.outcome).toEqual({ kind: 'incomplete' });
    expect(result.steps).toBe(5);
  });

  it('applies the CLI seed to scenario wall padding', async () => {
    const scenario: ScenarioSpec = {
      players: [{ hand: '123m 456m 789m 123p 55s 4s 6s' }],
    };

    const expected = buildScenarioState({ ...scenario, seed: 7 });
    const result = await simulateGame({ scenario, seed: 7 });

    // Player 0 discards from its fixed hand first; player 1's draw is
    // the first padded wall tile, shuffled with the CLI seed.
    const firstDraw = result.events.find(e => e.type === 'draw');
    expect(firstDraw).toMatchObject({ player: 1, tile: formatTileCode(expected.wall.tiles[0]) });

    // Same seed replays identically; a different seed reshuffles the wall.
    const replay = await simulateGame({ scenario, seed: 7 });
    expect(replay.events).toEqual(result.events);
  });

  it('throws on a no-progress loop instead of hanging', async () => {
    const broken: AIAgent = {
      config: createAIConfig('hard'),
      decideDiscard: async (player) => ({ ...player.hand[0], id: 'not-in-hand' }),
      decideMeld: async () => ({ action: 'pass' }),
      decideSelfDrawn: async () => ({ action: 'pass' }),
      getThinkTime: () => 0,
    };

    await expect(
      simulateGame({
        scenario: {
          players: [{ hand: '123m 456m 789m 123p 55s 4s 6s' }],
          currentPlayer: 0,
          turnAction: 'discard',
        },
        agents: { 0: broken },
      })
    ).rejects.toThrow(/no progress/i);
  });
});
