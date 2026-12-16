import { describe, expect, it, vi } from 'vitest';
import { createAIConfig, type AIAgent, type AIDecision } from '../ai/base';
import type { MeldAction } from '../core/meld';
import type { ScenarioSpec } from '../sim/scenario';
import { simulateGame } from '../sim/simulate';

function scriptedSelfDrawnAgent(
  pick: (actions: MeldAction[]) => MeldAction | undefined
): AIAgent {
  return {
    config: createAIConfig('hard'),
    decideDiscard: async (player) => player.hand[0],
    decideMeld: async (): Promise<AIDecision> => ({ action: 'pass' }),
    decideSelfDrawn: vi.fn(async (_player, actions: MeldAction[]): Promise<AIDecision> => {
      const chosen = pick(actions);
      return chosen ? { action: 'meld', meldAction: chosen } : { action: 'pass' };
    }),
    getThinkTime: () => 0,
  };
}

describe('drawn tile after flower compensation', () => {
  it('offers and applies an angang whose fourth tile came from flower replacement', async () => {
    const scenario: ScenarioSpec = {
      players: [{ hand: '111m 123s 456s 789p 55p 2p 4p' }],
      currentPlayer: 0,
      turnAction: 'draw',
      wall: 'f1 1m',
    };

    const agent = scriptedSelfDrawnAgent(actions => actions.find(a => a.type === 'angang'));
    const result = await simulateGame({ scenario, agents: { 0: agent, 1: agent, 2: agent, 3: agent } });

    const firstDraw = result.events.find(e => e.type === 'draw');
    expect(firstDraw).toMatchObject({ player: 0, tile: 'f1', source: 'wall' });

    expect(agent.decideSelfDrawn).toHaveBeenCalled();
    const offeredActions = (agent.decideSelfDrawn as ReturnType<typeof vi.fn>).mock
      .calls[0][1] as MeldAction[];
    expect(offeredActions.some(a => a.type === 'angang')).toBe(true);

    expect(result.events).toContainEqual({
      type: 'meld',
      player: 0,
      meldType: 'angang',
      tiles: ['1m', '1m', '1m', '1m'],
    });
    expect(
      result.state.players[0].melds.some(
        m => m.type === 'angang' && m.tiles.length === 4
      )
    ).toBe(true);
  });

  it('offers a peng-to-gang upgrade on the replacement tile, not the flower', async () => {
    const scenario: ScenarioSpec = {
      players: [
        {
          hand: '123s 456s 789p 55p 2p 4p',
          melds: [{ type: 'peng', tiles: '111m', source: 'discard' }],
        },
      ],
      currentPlayer: 0,
      turnAction: 'draw',
      wall: 'f1 1m',
    };

    const agent = scriptedSelfDrawnAgent(actions => actions.find(a => a.type === 'gang'));
    const result = await simulateGame({ scenario, agents: { 0: agent, 1: agent, 2: agent, 3: agent } });

    expect(agent.decideSelfDrawn).toHaveBeenCalled();
    const offeredActions = (agent.decideSelfDrawn as ReturnType<typeof vi.fn>).mock
      .calls[0][1] as MeldAction[];
    expect(offeredActions.some(a => a.type === 'gang')).toBe(true);

    expect(result.events).toContainEqual({
      type: 'meld',
      player: 0,
      meldType: 'gang',
      tiles: ['1m', '1m', '1m', '1m'],
    });
  });
});
