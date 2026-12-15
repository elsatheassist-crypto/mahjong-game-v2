import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import {
  createInitialState,
  GamePhase,
  playerChi,
  playerGang,
  playerPeng,
  type GameState,
} from '../core/game';
import { getAvailableActions } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';
import * as aiModule from '../ai';

/**
 * Sweep regression: after discarding, the AI walked into the claim
 * (waiting) branch as the claimant of its own discard. canPeng/canGang
 * have no discarder check, so getAvailableActions offered the AI a peng
 * on the tile it had just thrown — and taking it blocked every other
 * player's legitimate claim. The claim core functions must refuse a
 * self-claim, and the AI waiting branch must never evaluate its own
 * discard at all.
 */

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

/**
 * Player 1 has just discarded TONG5 and still holds two of them, so a
 * claim check without a discarder guard offers a peng on their own
 * discard. The other players hold nothing and cannot act on TONG5.
 */
function createOwnDiscardState(): GameState {
  const initialState = createInitialState();
  const players = initialState.players.map((player, index) =>
    index === 1
      ? {
          ...player,
          hand: [
            t(Suit.WAN, 1), t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 2),
            t(Suit.WAN, 3), t(Suit.WAN, 3), t(Suit.TIAO, 1), t(Suit.TIAO, 1),
            t(Suit.TIAO, 2), t(Suit.TIAO, 2), t(Suit.TIAO, 3), t(Suit.TIAO, 3),
            t(Suit.TONG, 1), t(Suit.TONG, 2),
            t(Suit.TONG, 5), t(Suit.TONG, 5),
          ],
          melds: [],
        }
      : { ...player, hand: [], melds: [] }
  );
  const lastDiscard = t(Suit.TONG, 5);

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 1,
    turnAction: 'waiting',
    lastDiscard,
    lastDiscardPlayer: 1,
    discardSequence: [lastDiscard],
    players,
  };
}

describe('no claiming your own discard (sweep)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('playerChi, playerPeng and playerGang refuse a self-claim', () => {
    const state = createOwnDiscardState();
    const ownDiscardIds = state.players[1].hand
      .filter((tile) => tile.suit === Suit.TONG && tile.value === 5)
      .map((tile) => tile.id);
    const meldTiles = [t(Suit.TONG, 5), t(Suit.TONG, 5), t(Suit.TONG, 5)];

    expect(playerPeng(state, 1, ownDiscardIds, meldTiles)).toBe(state);
    expect(playerGang(state, 1, ownDiscardIds, meldTiles)).toBe(state);
    expect(playerChi(state, 1, ownDiscardIds, meldTiles)).toBe(state);
  });

  it('the AI never claims its own discard; the turn walk proceeds', async () => {
    const mockAI = {
      decideDiscard: vi.fn(),
      decideMeld: vi.fn().mockImplementation(
        async (_player: unknown, availableActions: ReturnType<typeof getAvailableActions>) => {
          const peng = availableActions.find((a) => a.type === 'peng');
          expect(peng).toBeDefined();
          return { action: 'meld', meldAction: peng };
        },
      ),
      decideSelfDrawn: vi.fn(),
    };
    vi.spyOn(aiModule, 'createAI').mockReturnValue(mockAI as never);

    useGameStore.setState({ state: createOwnDiscardState(), isAITurn: true });

    await useGameStore.getState().executeAITurn();

    const result = useGameStore.getState();
    // The discarder must not form a meld on its own tile.
    expect(result.state.players[1].melds).toHaveLength(0);
    // The turn walk proceeds down the skipAction path.
    expect(result.state.turnAction).toBe('draw');
    expect(result.state.currentPlayer).toBe(2);
    // The discarder never even evaluates its own discard.
    expect(mockAI.decideMeld).not.toHaveBeenCalled();

    vi.restoreAllMocks();
  });
});
