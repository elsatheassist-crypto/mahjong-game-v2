import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createInitialState, GamePhase, setWinner, type GameState } from '../core/game';
import { createTile, Suit } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Regression test for issue #26: flower wins (八仙過海 / 七搶一) defined
 * their tai in score.ts but no caller ever passed specialType 'flower',
 * and score.ts counted flowers in the hand while the game tracks them in
 * player.flowers. A flower winner's hand is also not a winning shape, so
 * the isWin gate zeroed the breakdown. The winner scored 0-1 台 instead
 * of 8 (八仙) or 4 (七搶一).
 */

function createFlowerWinState(flowerCounts: number[]): GameState {
  const initialState = createInitialState();
  const players = initialState.players.map((player, i) => ({
    ...player,
    // A flower winner's hand is ordinary — not a winning shape.
    hand: [
      createTile(Suit.WAN, 1), createTile(Suit.WAN, 2), createTile(Suit.WAN, 3),
      createTile(Suit.WAN, 4), createTile(Suit.WAN, 5), createTile(Suit.WAN, 6),
      createTile(Suit.WAN, 7), createTile(Suit.WAN, 8), createTile(Suit.WAN, 9),
      createTile(Suit.TIAO, 1), createTile(Suit.TIAO, 2), createTile(Suit.TIAO, 3),
      createTile(Suit.TONG, 1), createTile(Suit.TONG, 2), createTile(Suit.TONG, 3),
      createTile(Suit.FENG, 1),
    ],
    melds: [],
    flowers: Array.from({ length: flowerCounts[i] ?? 0 }, (_, f) =>
      createTile(Suit.FLOWER, (f % 8) + 1),
    ),
  }));

  const playing: GameState = {
    ...initialState,
    phase: GamePhase.PLAYING,
    players,
  };
  return setWinner(playing, 0, 'flower');
}

describe('flower win scoring (issue #26)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('八仙過海 (8 flowers) scores 8 tai', () => {
    useGameStore.setState({ state: createFlowerWinState([8, 0, 0, 0]), isAITurn: false });
    expect(useGameStore.getState().state.winType).toBe('flower');

    useGameStore.getState().confirmReveal();

    const breakdown = useGameStore.getState().state.winScoreBreakdown!;
    const names = breakdown.details.map((d) => d.name);
    expect(names).toContain('八仙過海');
    expect(breakdown.total).toBe(8);
  });

  it('七搶一 (7 flowers, one held by another player) scores 4 tai', () => {
    useGameStore.setState({ state: createFlowerWinState([7, 1, 0, 0]), isAITurn: false });

    useGameStore.getState().confirmReveal();

    const breakdown = useGameStore.getState().state.winScoreBreakdown!;
    const names = breakdown.details.map((d) => d.name);
    expect(names).toContain('七搶一');
    expect(breakdown.total).toBe(4);
  });
});
