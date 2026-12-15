import { describe, expect, it } from 'vitest';
import { canWinByClaimingDiscard, checkWin } from '../core/win';
import { createTile, Suit, type Tile } from '../core/tile';
import type { Meld } from '../core/player';

/**
 * Regression test for issue #32: canWinByClaimingDiscard rejected any
 * hand whose waiting-phase total was not exactly 16, so hands with ANY
 * gang (total 16 + gangCount) could never ron a discard. checkWin
 * already validates expectedTiles = 17 + gangCount on the test hand.
 */

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

// 4 sets + pair = 14 tiles: WAN1-2-3, WAN4-5-6, TIAO1-2-3, TONG1-2-3, pair TONG5.
function fourSetsAndPair(): Tile[] {
  return [
    t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 3),
    t(Suit.WAN, 4), t(Suit.WAN, 5), t(Suit.WAN, 6),
    t(Suit.TIAO, 1), t(Suit.TIAO, 2), t(Suit.TIAO, 3),
    t(Suit.TONG, 1), t(Suit.TONG, 2), t(Suit.TONG, 3),
    t(Suit.TONG, 5), t(Suit.TONG, 5),
  ];
}

describe('canWinByClaimingDiscard with gangs (issue #32)', () => {
  it('a no-gang hand waiting on a discard still rons (guard unchanged)', () => {
    // Waiting phase, no melds: hand 16 = 4 sets + pair + TIAO4-5
    // (waiting on TIAO6 to complete the fifth set).
    const hand = [
      ...fourSetsAndPair(),
      t(Suit.TIAO, 4), t(Suit.TIAO, 5),
    ];
    expect(hand).toHaveLength(16);
    expect(canWinByClaimingDiscard(hand, [], t(Suit.TIAO, 6))).toBe(true);
  });

  it('a hand with one gang can ron a discard', () => {
    const gang: Meld = {
      type: 'gang',
      tiles: [t(Suit.WAN, 7), t(Suit.WAN, 7), t(Suit.WAN, 7), t(Suit.WAN, 7)],
      source: 'self',
    };
    // Waiting phase with one gang: hand 13 + gang 4 = 17 = 16 + gangCount.
    // Hand = 4 sets + a single TONG5, waiting on its pair.
    const hand = fourSetsAndPair().slice(0, 13);
    expect(hand).toHaveLength(13);
    // Sanity: checkWin accepts the claimed hand (14 + 4 = 18 = 17 + 1).
    expect(checkWin([...hand, t(Suit.TONG, 5)], [gang]).isWin).toBe(true);
    // Today this returns false: the total guard demands exactly 16.
    expect(canWinByClaimingDiscard(hand, [gang], t(Suit.TONG, 5))).toBe(true);
  });

  it('still rejects a non-winning claim with a gang', () => {
    const gang: Meld = {
      type: 'gang',
      tiles: [t(Suit.WAN, 7), t(Suit.WAN, 7), t(Suit.WAN, 7), t(Suit.WAN, 7)],
      source: 'self',
    };
    const hand = [...fourSetsAndPair().slice(0, 12), t(Suit.FENG, 2)];
    expect(canWinByClaimingDiscard(hand, [gang], t(Suit.TONG, 4))).toBe(false);
  });
});
