import { describe, expect, it } from 'vitest';
import { calculateScoreBreakdown } from '../core/score';
import { createTile, Suit, type Tile } from '../core/tile';
import type { Meld } from '../core/player';

/**
 * Regression test for the sweep's stacked-tai finding: getWinType
 * returned exactly one win type (first by priority), so a hand with two
 * scoreable features only scored the higher-priority one — 清一色 + 碰碰胡
 * scored 8 instead of 12, 門清 + 清一色 scored 8 instead of 9. score.ts's
 * independent per-type pushes show stacking is intended; the win-type
 * lookup must return every applicable type.
 */

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

function count(n: number, suit: Suit, value: number): Tile[] {
  return Array.from({ length: n }, () => t(suit, value));
}

describe('stacked pattern tai (sweep FIX 4)', () => {
  it('清一色 + 碰碰胡 scores 8 + 4 = 12', () => {
    // Two open WAN pungs + hand of WAN triplets and a pair: all tiles
    // are one number suit (清一色) and every set is a triplet (碰碰胡).
    const melds: Meld[] = [
      { type: 'peng', tiles: count(3, Suit.WAN, 7), source: t(Suit.WAN, 7) },
      { type: 'peng', tiles: count(3, Suit.WAN, 8), source: t(Suit.WAN, 8) },
    ];
    const hand = [
      ...count(3, Suit.WAN, 3),
      ...count(3, Suit.WAN, 4),
      ...count(3, Suit.WAN, 5),
      ...count(2, Suit.WAN, 6),
    ];

    const breakdown = calculateScoreBreakdown(hand, melds);
    const names = breakdown.details.map((d) => d.name);
    expect(names).toContain('清一色');
    expect(names).toContain('碰碰胡');
    // Today getWinType returns 清一色 alone (checked first) → total 8.
    expect(breakdown.total).toBe(12);
  });

  it('門清 + 清一色 scores 8 + 1 = 9', () => {
    // Fully concealed all-WAN hand: 5 sets + pair.
    const hand = [
      ...count(3, Suit.WAN, 1),
      ...count(3, Suit.WAN, 2),
      ...count(3, Suit.WAN, 3),
      ...count(3, Suit.WAN, 4),
      ...count(3, Suit.WAN, 5),
      ...count(2, Suit.WAN, 6),
    ];

    const breakdown = calculateScoreBreakdown(hand, []);
    const names = breakdown.details.map((d) => d.name);
    expect(names).toContain('清一色');
    expect(names).toContain('門清');
    // Today 清一色 returns first and 門清 is unreachable → total 8.
    expect(breakdown.total).toBe(9);
  });

  it('大四喜 + 字一色 scores 16 + 8 = 24', () => {
    // Four open wind pungs + a concealed honors pair/triplet.
    const winds: Meld[] = ([
      [Suit.FENG, 1], [Suit.FENG, 2], [Suit.FENG, 3], [Suit.FENG, 4],
    ] as const).map(([suit, value]) => ({
      type: 'peng' as const,
      tiles: count(3, suit, value),
      source: t(suit, value),
    }));
    const hand = [
      ...count(3, Suit.JIAN, 1),
      ...count(2, Suit.JIAN, 2),
    ];

    const breakdown = calculateScoreBreakdown(hand, winds);
    const names = breakdown.details.map((d) => d.name);
    expect(names).toContain('大四喜');
    expect(names).toContain('字一色');
    // The hand is also all-triplets, so 碰碰胡 stacks too: every
    // applicable pattern counts (16 + 8 + 4 = 28). Today 大四喜 returns
    // alone → total 16.
    expect(names).toContain('碰碰胡');
    expect(breakdown.total).toBe(28);
  });

  it('a plain standard win still scores exactly the base 1 (control)', () => {
    // Mixed-suit chi melds + mixed hand → standard only.
    const melds: Meld[] = [
      { type: 'chi', tiles: [t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 3)], source: t(Suit.WAN, 3) },
      { type: 'chi', tiles: [t(Suit.TIAO, 4), t(Suit.TIAO, 5), t(Suit.TIAO, 6)], source: t(Suit.TIAO, 6) },
    ];
    const hand = [
      ...count(3, Suit.TONG, 1),
      ...count(3, Suit.TONG, 2),
      ...count(3, Suit.FENG, 1),
      ...count(2, Suit.FENG, 2),
    ];

    const breakdown = calculateScoreBreakdown(hand, melds);
    expect(breakdown.details.map((d) => d.name)).toEqual(['基本胡']);
    expect(breakdown.total).toBe(1);
  });
});
