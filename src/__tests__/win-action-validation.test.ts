import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Sweep regression: winAction validated nothing. In the waiting phase it
 * declared a 点炮 win on any discard; in the discard phase a zimo on any
 * hand. A mis-click (or a stale assist call) would end the game on an
 * illegal win. Each branch must validate the winning shape first and
 * change nothing when it does not hold.
 */

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

// 16 tiles of pairs — never a winning shape, with or without TONG5.
function pairFillers(): Tile[] {
  return [
    t(Suit.WAN, 1), t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 2),
    t(Suit.WAN, 3), t(Suit.WAN, 3), t(Suit.TIAO, 1), t(Suit.TIAO, 1),
    t(Suit.TIAO, 2), t(Suit.TIAO, 2), t(Suit.TIAO, 3), t(Suit.TIAO, 3),
    t(Suit.TONG, 1), t(Suit.TONG, 1), t(Suit.TONG, 2), t(Suit.TONG, 2),
  ];
}

// Waiting phase: player 1 discarded TONG5; the human cannot win on it.
function createNoRonState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];
  const lastDiscard = t(Suit.TONG, 5);

  players[0] = { ...players[0], hand: pairFillers(), melds: [] };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 0,
    turnAction: 'waiting',
    lastDiscard,
    lastDiscardPlayer: 1,
    discardSequence: [lastDiscard],
    players,
  };
}

// Discard phase with a pending self-drawn tile, but an incomplete hand.
function createNoZimoState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];

  players[0] = {
    ...players[0],
    hand: [...pairFillers(), t(Suit.TONG, 5)],
    melds: [],
  };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 0,
    turnAction: 'discard',
    lastAction: 'draw',
    players,
  };
}

describe('winAction validates the winning hand (sweep)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('no ron on a discard that does not complete the hand', () => {
    const state = createNoRonState();
    useGameStore.setState({ state, isAITurn: false });

    useGameStore.getState().winAction();

    const result = useGameStore.getState();
    expect(result.state.winner).toBeNull();
    expect(result.state).toEqual(state);
  });

  it('no zimo on an incomplete hand', () => {
    const state = createNoZimoState();
    useGameStore.setState({ state, isAITurn: false });

    useGameStore.getState().winAction();

    const result = useGameStore.getState();
    expect(result.state.winner).toBeNull();
    expect(result.state).toEqual(state);
  });
});
