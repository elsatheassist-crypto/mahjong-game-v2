import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { getSelfDrawnActions, type MeldAction } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Sweep regression: a flower drawn as a kong replacement stayed in the
 * hand — no compensation ran on either kong path — so the hand held an
 * uncompensated flower, checkWin could never pass, and that player could
 * never win again. Normal draws compensate (deal, human draw, AI draw);
 * kong replacement draws must too.
 */

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

// Wall: first tile is the kong replacement (a flower), then real tiles.
function wallWithFlowerFirst(): { tiles: Tile[]; position: number } {
  return {
    tiles: [
      t(Suit.FLOWER, 3),
      t(Suit.TONG, 9),
      ...Array.from({ length: 20 }, (_, i) => t(Suit.TONG, (i % 9) + 1)),
    ],
    position: 0,
  };
}

function createAngangState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];
  const hand = [
    t(Suit.WAN, 2), t(Suit.WAN, 2), t(Suit.WAN, 2), t(Suit.WAN, 2),
    t(Suit.WAN, 1), t(Suit.WAN, 3), t(Suit.WAN, 4), t(Suit.WAN, 5),
    t(Suit.WAN, 6), t(Suit.WAN, 7), t(Suit.WAN, 8),
    t(Suit.TIAO, 1), t(Suit.TIAO, 2), t(Suit.TIAO, 4),
    t(Suit.TONG, 1), t(Suit.TONG, 2), t(Suit.TONG, 4),
  ];
  players[0] = { ...players[0], hand, melds: [] };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 0,
    turnAction: 'discard',
    wall: wallWithFlowerFirst(),
    players,
  };
}

describe('kong replacement compensates flowers (sweep)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('暗槓 whose replacement is a flower compensates it away', () => {
    const state = createAngangState();
    useGameStore.setState({ state, lastDrawnTileId: state.players[0].hand[0].id });
    useGameStore.getState().gangAction();

    const result = useGameStore.getState();
    const human = result.state.players[0];
    const flowersInHand = human.hand.filter((tile) => tile.suit === Suit.FLOWER);

    // The flower must not sit in the hand; it moves to the flower area
    // and a real tile is drawn in its place.
    expect(flowersInHand).toHaveLength(0);
    expect(human.flowers).toHaveLength(1);
    // 17 - 4 konged + 1 compensated replacement = 14 real tiles.
    expect(human.hand).toHaveLength(14);
    expect(result.state.turnAction).toBe('discard');
  });

  it('明槓 (claimed kong) whose replacement is a flower compensates it away', () => {
    const initialState = createInitialState();
    const players = [...initialState.players];
    const lastDiscard = t(Suit.WAN, 7);
    players[0] = {
      ...players[0],
      hand: [
        t(Suit.WAN, 7), t(Suit.WAN, 7), t(Suit.WAN, 7),
        t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 3),
        t(Suit.WAN, 4), t(Suit.WAN, 5), t(Suit.WAN, 6),
        t(Suit.TIAO, 1), t(Suit.TIAO, 2), t(Suit.TIAO, 3),
        t(Suit.TONG, 1), t(Suit.TONG, 2), t(Suit.TONG, 3),
        t(Suit.TONG, 5), t(Suit.TONG, 5),
      ],
      melds: [],
    };

    useGameStore.setState({
      state: {
        ...initialState,
        phase: GamePhase.PLAYING,
        currentPlayer: 0,
        turnAction: 'waiting',
        lastDiscard,
        lastDiscardPlayer: 1,
        discardSequence: [lastDiscard],
        wall: wallWithFlowerFirst(),
        players,
      },
    });
    useGameStore.getState().gangAction();

    const human = useGameStore.getState().state.players[0];
    expect(human.hand.filter((tile) => tile.suit === Suit.FLOWER)).toHaveLength(0);
    expect(human.flowers).toHaveLength(1);
    // 16 - 3 claimed + 1 compensated replacement = 14.
    expect(human.hand).toHaveLength(14);
  });

  it('a normal (non-flower) replacement is unchanged by the fix', () => {
    const state = createAngangState();
    // Swap the wall so the replacement is a real tile.
    const wall = { tiles: [t(Suit.TONG, 9), ...state.wall.tiles.slice(1)], position: 0 };
    useGameStore.setState({ state: { ...state, wall }, lastDrawnTileId: state.players[0].hand[0].id });
    useGameStore.getState().gangAction();

    const human = useGameStore.getState().state.players[0];
    expect(human.hand).toHaveLength(14);
    expect(human.flowers).toHaveLength(0);
    expect(human.hand.some((tile) => tile.id === wall.tiles[0].id)).toBe(true);
  });
});
