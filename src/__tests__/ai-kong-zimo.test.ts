import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { getSelfDrawnActions } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Regression test for issue #21: after an AI kong (暗槓/補槓), the
 * replacement tile is auto-discarded without a zimo check, so a
 * completing tile is thrown away and 槓上開花 never happens for the AI.
 * The human path checks for a win in the discard phase; the AI path
 * must do the same right after the replacement draw.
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

  // 13 tiles: WAN1×3, WAN2×3 (two complete sets), WAN5×2 (pair),
  // WAN3×2 (waiting for the third WAN3 as the replacement).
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
  // The bug is in the store's post-kong flow, not the decision. Pin the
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

describe('AI 槓上開花 (issue #21)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('declares a zimo win when the replacement tile after AI 補槓 completes the hand', async () => {
    const state = createAIDrawState();

    useGameStore.setState({ state, isAITurn: true });
    await useGameStore.getState().executeAITurn();

    const result = useGameStore.getState();
    // The replacement WAN3 completes three WAN1-2-3 sets plus a pair,
    // with the WAN7 gang meld: 14 hand + 4 meld = 18 tiles. The AI must
    // win immediately instead of discarding the completing tile. Every
    // win exit ends at REVEAL; confirmReveal reaches GAME_OVER.
    expect(result.state.winner).toBe(1);
    expect(result.state.winType).toBe('zimo');
    expect(result.state.phase).toBe(GamePhase.REVEAL);

    useGameStore.getState().confirmReveal();
    expect(useGameStore.getState().state.phase).toBe(GamePhase.GAME_OVER);
  });
});
