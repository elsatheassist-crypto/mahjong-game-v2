import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { createInitialState, GamePhase, setWinner } from '../core/game';
import { createTile, Suit } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Regression test for issue #10: a win whose melds mix peng and chi
 * (or contain honors) classifies as 'standard' in getWinType, and the
 * score fallback awarded 基本胡 0 台 — the winner got zero points.
 * Every win has a base tai; 'standard' must score 1 like 門清/平胡 do.
 */

function t(suit: Suit, value: number) {
  return createTile(suit, value);
}

function createStandardDianpaoState() {
  const initialState = createInitialState();
  const players = [...initialState.players];

  // Player 1: peng of WAN7 + chi of TIAO1-2-3 (both claimed from others),
  // hand 11 tiles = WAN1-2-3, WAN4-5-6, pair of TONG5 — a standard win shape.
  players[1] = {
    ...players[1],
    hand: [
      t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 3),
      t(Suit.WAN, 4), t(Suit.WAN, 5), t(Suit.WAN, 6),
      t(Suit.TONG, 5), t(Suit.TONG, 5),
      t(Suit.TIAO, 9), t(Suit.TIAO, 9), t(Suit.TIAO, 9),
    ],
    melds: [
      { type: 'peng' as const, tiles: [t(Suit.WAN, 7), t(Suit.WAN, 7), t(Suit.WAN, 7)], source: t(Suit.WAN, 7) },
      { type: 'chi' as const, tiles: [t(Suit.TIAO, 1), t(Suit.TIAO, 2), t(Suit.TIAO, 3)], source: t(Suit.TIAO, 3) },
    ],
  };

  return setWinner(
    { ...initialState, phase: GamePhase.PLAYING, currentPlayer: 1, players },
    1,
    'dianpao',
  );
}

describe('基本台 scoring (issue #10)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('a standard win scores the base tai instead of 0', () => {
    useGameStore.setState({ state: createStandardDianpaoState(), isAITurn: false });
    useGameStore.getState().confirmReveal();

    const breakdown = useGameStore.getState().state.winScoreBreakdown!;
    // Mixed peng+chi melds classify as 'standard': no pattern tai, but
    // every win carries the base 1 tai. Today it scores 基本胡 0 台.
    const basic = breakdown.details.find((d) => d.name === '基本胡');
    expect(basic).toBeDefined();
    expect(basic!.tai).toBe(1);
    expect(breakdown.total).toBe(1);
  });

  it('a standard self-drawn win is base tai plus 自摸', () => {
    const state = createStandardDianpaoState();
    // Re-declare the same win as a zimo to cover the 自摸 pairing.
    const zimoState = setWinner(
      { ...state, phase: GamePhase.PLAYING },
      state.winner ?? 1,
      'zimo',
    );
    useGameStore.setState({ state: zimoState, isAITurn: false });
    useGameStore.getState().confirmReveal();

    const breakdown = useGameStore.getState().state.winScoreBreakdown!;
    const names = breakdown.details.map((d) => d.name);
    expect(names).toContain('基本胡');
    expect(names).toContain('自摸');
    expect(breakdown.total).toBe(2);
  });
});
