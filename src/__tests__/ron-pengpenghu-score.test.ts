import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Sweep regression: a ron (點炮) never scored 碰碰胡. confirmReveal
 * scored the winner's hand without the claimed tile — the tile is still
 * state.lastDiscard and never entered the hand — so checkWin saw one
 * tile too few, rejected the shape, and the breakdown came back empty.
 * A ron IS a winning hand: the claimed tile belongs in the scored hand.
 */

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

function pengMeld(suit: Suit, value: number) {
  return {
    type: 'peng' as const,
    tiles: [t(suit, value), t(suit, value), t(suit, value)],
    source: t(suit, value),
  };
}

/**
 * Four open triplets plus the pair, waiting on the fifth triplet's tile:
 * player 0 holds TIAO5×2 and TONG9×2 and player 1 discarded TIAO5, so
 * the ron completes 碰碰胡 (4 peng melds + one triplet + pair).
 */
function createRonState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];
  const lastDiscard = t(Suit.TIAO, 5);

  players[0] = {
    ...players[0],
    hand: [t(Suit.TIAO, 5), t(Suit.TIAO, 5), t(Suit.TONG, 9), t(Suit.TONG, 9)],
    melds: [
      pengMeld(Suit.WAN, 1),
      pengMeld(Suit.WAN, 2),
      pengMeld(Suit.WAN, 3),
      pengMeld(Suit.WAN, 4),
    ],
  };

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

describe('ron wins score with the claimed tile (sweep)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('a 碰碰胡 ron scores 碰碰胡 at confirmReveal', () => {
    useGameStore.setState({ state: createRonState(), isAITurn: false });

    useGameStore.getState().winAction();

    const revealed = useGameStore.getState().state;
    expect(revealed.phase).toBe(GamePhase.REVEAL);
    expect(revealed.winType).toBe('dianpao');

    useGameStore.getState().confirmReveal();

    const breakdown = useGameStore.getState().state.winScoreBreakdown!;
    const names = breakdown.details.map((d) => d.name);
    expect(names).toContain('碰碰胡');
    expect(breakdown.details.find((d) => d.name === '碰碰胡')!.tai).toBe(4);
    expect(breakdown.total).toBeGreaterThanOrEqual(4);
  });
});
