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

describe('ron guards (final review)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('refuses a self-ron: lastDiscardPlayer === 0', () => {
    const initialState = createInitialState();
    const players = [...initialState.players];
    const ownDiscard = createTile(Suit.WAN, 3);
    // Hand completed by the player's own discarded tile.
    players[0] = {
      ...players[0],
      hand: [
        createTile(Suit.WAN, 1), createTile(Suit.WAN, 2), createTile(Suit.WAN, 4),
        createTile(Suit.WAN, 5), createTile(Suit.WAN, 6),
        createTile(Suit.TIAO, 1), createTile(Suit.TIAO, 2), createTile(Suit.TIAO, 3),
        createTile(Suit.TONG, 1), createTile(Suit.TONG, 2), createTile(Suit.TONG, 3),
        createTile(Suit.TONG, 5), createTile(Suit.TONG, 5),
        createTile(Suit.WAN, 7), createTile(Suit.WAN, 8), createTile(Suit.WAN, 9),
      ],
      melds: [],
    };
    useGameStore.setState({
      state: {
        ...initialState,
        phase: GamePhase.PLAYING,
        currentPlayer: 0,
        turnAction: 'waiting',
        lastDiscard: ownDiscard,
        lastDiscardPlayer: 0,
        discardSequence: [ownDiscard],
        players,
      },
      isAITurn: false,
    });

    useGameStore.getState().winAction();
    expect(useGameStore.getState().state.winner).toBeNull();
  });

  it('refuses a stale ron while it is the draw phase', () => {
    const initialState = createInitialState();
    const players = [...initialState.players];
    // A genuinely valid ron shape (16 tiles waiting on WAN3), but the
    // state says it is the draw phase — a ron may only be declared in
    // the waiting phase off someone else's discard.
    const staleDiscard = createTile(Suit.WAN, 3);
    players[0] = {
      ...players[0],
      hand: [
        createTile(Suit.WAN, 1), createTile(Suit.WAN, 2),
        createTile(Suit.WAN, 4), createTile(Suit.WAN, 5), createTile(Suit.WAN, 6),
        createTile(Suit.WAN, 7), createTile(Suit.WAN, 8), createTile(Suit.WAN, 9),
        createTile(Suit.TIAO, 1), createTile(Suit.TIAO, 2), createTile(Suit.TIAO, 3),
        createTile(Suit.TONG, 1), createTile(Suit.TONG, 2), createTile(Suit.TONG, 3),
        createTile(Suit.TONG, 5), createTile(Suit.TONG, 5),
      ],
      melds: [],
    };
    useGameStore.setState({
      state: {
        ...initialState,
        phase: GamePhase.PLAYING,
        currentPlayer: 0,
        turnAction: 'draw',
        lastDiscard: staleDiscard,
        lastDiscardPlayer: 2,
        players,
      },
      isAITurn: false,
    });

    useGameStore.getState().winAction();
    expect(useGameStore.getState().state.winner).toBeNull();
  });
});
