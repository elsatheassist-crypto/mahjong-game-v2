import { describe, expect, it } from 'vitest';
import { calculateScoreBreakdown } from '../core/score';
import type { Meld } from '../core/player';
import { createTile, Suit, type Tile } from '../core/tile';
import { checkWin } from '../core/win';

// 16-tile rules: a win is 5 sets + pair (17 tiles, +1 per gang). The gang and
// peng melds count as 2 sets, so the hand supplies the other 3 sets + pair.
const hand: Tile[] = [
  createTile(Suit.WAN, 1),
  createTile(Suit.WAN, 2),
  createTile(Suit.WAN, 3),
  createTile(Suit.TIAO, 1),
  createTile(Suit.TIAO, 2),
  createTile(Suit.TIAO, 3),
  createTile(Suit.WAN, 8),
  createTile(Suit.WAN, 8),
  createTile(Suit.WAN, 8),
  createTile(Suit.WAN, 9),
  createTile(Suit.WAN, 9),
];

const melds: Meld[] = [
  {
    type: 'gang',
    tiles: [
      createTile(Suit.WAN, 7),
      createTile(Suit.WAN, 7),
      createTile(Suit.WAN, 7),
      createTile(Suit.WAN, 7),
    ],
    source: 'self',
  },
  {
    type: 'peng',
    tiles: [
      createTile(Suit.TONG, 5),
      createTile(Suit.TONG, 5),
      createTile(Suit.TONG, 5),
    ],
    source: createTile(Suit.TONG, 5),
  },
];

describe('calculateScoreBreakdown special types (issue #22)', () => {
  it("scores 'gangshanghua' as both 自摸 1 and 槓上開花 1", () => {
    expect(checkWin(hand, melds).isWin).toBe(true);

    const { details, total } = calculateScoreBreakdown(hand, melds, 'gangshanghua');
    const names = details.map((d) => d.name);
    expect(names).toContain('自摸');
    expect(names).toContain('槓上開花');
    expect(details.find((d) => d.name === '自摸')?.tai).toBe(1);
    expect(details.find((d) => d.name === '槓上開花')?.tai).toBe(1);
    expect(total).toBeGreaterThanOrEqual(2);
  });

  it("scores 'zimo' with the base tai: 自摸 1 + 基本胡 1 (issue #10)", () => {
    const { details, total } = calculateScoreBreakdown(hand, melds, 'zimo');
    expect(details.map((d) => d.name)).toEqual(['自摸', '基本胡']);
    expect(total).toBe(2);
  });

  it('scores a hand without specialType at the base tai (issue #10)', () => {
    const { details, total } = calculateScoreBreakdown(hand, melds);
    expect(details).toEqual([{ name: '基本胡', tai: 1, type: 'standard' }]);
    expect(total).toBe(1);
  });
});
