import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { getSelfDrawnActions } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Regression test for issue #19: the AI 補槓 (upgrade peng to gang) block
 * never drew a replacement tile, so the AI's hand stayed one tile short
 * forever and checkWin's expectedTiles = 17 + gangCount never matched —
 * that AI could no longer win the game. The human path (PR #18) draws
 * the replacement; the AI path must match.
 */

const kongTile = () => createTile(Suit.WAN, 7);

function createAIBugangWall(): { tiles: Tile[]; position: number } {
  // First tile is what nextTurn draws; enough tiles behind to pass the
  // 鐵八墩 gate (getRemainingTiles > 16).
  return {
    tiles: [
      kongTile(),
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
      createTile(Suit.WAN, 2),
      createTile(Suit.WAN, 3),
      createTile(Suit.WAN, 4),
      createTile(Suit.WAN, 5),
      createTile(Suit.WAN, 6),
      createTile(Suit.WAN, 8),
      createTile(Suit.WAN, 9),
      createTile(Suit.TIAO, 1),
      createTile(Suit.TIAO, 2),
      createTile(Suit.TIAO, 3),
      createTile(Suit.TONG, 1),
      createTile(Suit.TONG, 2),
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
    wall: createAIBugangWall(),
    players,
  };
}

vi.mock('../ai', () => ({
  // The bug is in the store's meld branch, not the decision. Pin the
  // decision to the bugang option the real getSelfDrawnActions produced.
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

describe('AI 補槓 draws a replacement tile (issue #19)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('AI upgrading peng to gang ends with 18 total tiles (14 hand + 4 meld)', async () => {
    const state = createAIDrawState();

    useGameStore.setState({ state, isAITurn: true });
    await useGameStore.getState().executeAITurn();

    const result = useGameStore.getState();
    const ai = result.state.players[1];
    const meldTiles = ai.melds.reduce((sum, m) => sum + m.tiles.length, 0);

    expect(result.state.turnAction).toBe('discard');
    expect(ai.melds).toHaveLength(1);
    expect(ai.melds[0].type).toBe('gang');
    expect(meldTiles).toBe(4);
    // 13 hand + 1 drawn - 1 konged + 1 replacement = 14; 14 + 4 = 18 total.
    expect(ai.hand).toHaveLength(14);
    expect(ai.hand.length + meldTiles).toBe(18);
    // The wall advanced twice: the draw and the replacement.
    expect(result.state.wall.position).toBe(2);
  });
});
