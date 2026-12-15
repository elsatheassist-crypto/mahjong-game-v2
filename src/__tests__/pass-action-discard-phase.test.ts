import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Sweep regression: the 過 button next to 自摸胡 calls passAction during
 * the discard phase, where it runs skipAction against a stale discard.
 * That walks the turn with no live claim window — desyncing the hands
 * and destroying a hand the player was about to win with. passAction is
 * only meaningful while a claim is pending (turnAction 'waiting').
 */

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

/**
 * Discard phase for the human, with a stale lastDiscard left over from
 * the previous claim window (player 2 threw TONG5). Nobody holds
 * anything, so skipAction would walk the turn to player 3.
 */
function createDiscardPhaseState(): GameState {
  const initialState = createInitialState();
  const players = initialState.players.map((player, index) =>
    index === 0
      ? {
          ...player,
          hand: [
            t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 3), t(Suit.WAN, 5),
            t(Suit.WAN, 6), t(Suit.WAN, 7), t(Suit.TIAO, 1), t(Suit.TIAO, 2),
            t(Suit.TIAO, 3), t(Suit.TIAO, 5), t(Suit.TIAO, 6), t(Suit.TIAO, 7),
            t(Suit.TONG, 1), t(Suit.TONG, 2), t(Suit.TONG, 3), t(Suit.TONG, 5),
            t(Suit.TONG, 6),
          ],
          melds: [],
        }
      : { ...player, hand: [], melds: [] }
  );
  const lastDiscard = t(Suit.TONG, 5);

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 0,
    turnAction: 'discard',
    lastDiscard,
    lastDiscardPlayer: 2,
    discardSequence: [lastDiscard],
    players,
  };
}

describe('passAction only runs in the waiting phase (sweep)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('passAction in the discard phase changes nothing', () => {
    const state = createDiscardPhaseState();
    useGameStore.setState({ state, isAITurn: false });

    useGameStore.getState().passAction();

    const result = useGameStore.getState();
    expect(result.state).toEqual(state);
    expect(result.state.currentPlayer).toBe(0);
    expect(result.state.turnAction).toBe('discard');
    expect(result.state.lastDiscard?.id).toBe(state.lastDiscard?.id);
  });
});
