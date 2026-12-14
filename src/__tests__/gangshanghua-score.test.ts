import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { getSelfDrawnActions } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Regression test for issue #22: 槓上開花 (winning on the replacement
 * tile drawn after a kong) is defined as 1 tai in score.ts but no caller
 * ever passes it, so kong wins score as plain 自摸 only. The AI kong
 * path is the cheapest way to drive the full win → confirmReveal →
 * score chain; the derivation lives in confirmReveal, so this also
 * covers the human path once the score asserts pass.
 */

const kongTile = () => createTile(Suit.WAN, 7);

function createWall(): { tiles: Tile[]; position: number } {
  // tiles[0] is the drawn tile (4th WAN7, upgrades the peng to gang),
  // tiles[1] is the replacement that completes WAN1-2-3 three sets.
  return {
    tiles: [
      kongTile(),
      createTile(Suit.WAN, 3),
      ...Array.from({ length: 20 }, (_, i) => createTile(Suit.TONG, (i % 9) + 1)),
    ],
    position: 0,
  };
}

function createAIDrawState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];

  players[1] = {
    ...players[1],
    hand: [
      createTile(Suit.WAN, 1),
      createTile(Suit.WAN, 1),
      createTile(Suit.WAN, 1),
      createTile(Suit.WAN, 2),
      createTile(Suit.WAN, 2),
      createTile(Suit.WAN, 2),
      createTile(Suit.WAN, 3),
      createTile(Suit.WAN, 3),
      createTile(Suit.WAN, 5),
      createTile(Suit.WAN, 5),
      createTile(Suit.TIAO, 1),
      createTile(Suit.TIAO, 2),
      createTile(Suit.TIAO, 3),
    ],
    melds: [
      {
        type: 'peng' as const,
        tiles: [kongTile(), kongTile(), kongTile()],
        source: kongTile(),
      },
    ],
  };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 1,
    turnAction: 'draw',
    wall: createWall(),
    players,
  };
}

vi.mock('../ai', () => ({
  createAI: () => ({
    decideSelfDrawn: async (
      _player: unknown,
      availableActions: ReturnType<typeof getSelfDrawnActions>,
    ) => {
      const bugang = availableActions.find((a) => a.type === 'gang' && a.meld.source === 'self');
      expect(bugang).toBeDefined();
      return { action: 'meld', meldAction: bugang };
    },
  }),
}));

describe('槓上開花 scoring (issue #22)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('scores a win on the kong replacement tile with 自摸 and 槓上開花', async () => {
    useGameStore.setState({ state: createAIDrawState(), isAITurn: true });
    await useGameStore.getState().executeAITurn();

    expect(useGameStore.getState().state.winType).toBe('zimo');
    useGameStore.getState().confirmReveal();

    const breakdown = useGameStore.getState().state.winScoreBreakdown;
    expect(breakdown).toBeDefined();
    const names = breakdown!.details.map((d) => d.name);
    // 自摸 1 + 槓上開花 1 = 2. A gang meld breaks 平胡 eligibility
    // (win.ts requires all-chi melds), so the hand classifies as standard.
    // Today only 自摸 1 is awarded.
    expect(names).toContain('自摸');
    expect(names).toContain('槓上開花');
    expect(breakdown!.total).toBe(2);
  });
});
