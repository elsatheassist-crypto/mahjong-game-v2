import { describe, expect, it } from 'vitest';
import type { GameState } from '../core/game';
import { buildScenarioState } from '../sim/scenario';
import { Suit, createTile, isSameTile, type Tile } from '../core/tile';
import { NormalAI } from '../ai/normal';
import { HardAI } from '../ai/hard';

// Opening hand for player 0 with three complete melds plus isolated
// tiles: 9p (terminal), 9s (terminal), and East (honor). 12p, 4s 55s are
// the remaining shape. 17 tiles, the dealer's opening discard.
const OPENING_HAND = '123456789m 12p 4s 55s 9p 9s 1z';

// Fill the other three seats with full 16-tile hands from tiles absent
// from OPENING_HAND so the wall stays deep and nobody is in defense.
const FILLER_HANDS = [
  '3333p 4444p 5555p 6666p',
  '7777p 8888p 1111s 2222s',
  '3333s 6666s 7777s 8888s',
];

function openingState(hand: string = OPENING_HAND): GameState {
  return buildScenarioState({
    players: [
      { hand },
      { hand: FILLER_HANDS[0] },
      { hand: FILLER_HANDS[1] },
      { hand: FILLER_HANDS[2] },
    ],
    currentPlayer: 0,
    turnAction: 'discard',
  });
}

function expectDiscard(tile: Tile, suit: Suit, value: number): void {
  expect(isSameTile(tile, createTile(suit, value))).toBe(true);
}

describe('AI opening discard: isolated honor tiles (issue #15)', () => {
  it('normal AI discards an isolated honor before an isolated terminal', async () => {
    const state = openingState();
    const tile = await new NormalAI(() => 0.5).decideDiscard(state.players[0], state);
    expectDiscard(tile, Suit.FENG, 1);
  });

  it('hard AI discards an isolated honor before an isolated terminal', async () => {
    const state = openingState();
    const tile = await new HardAI(() => 0.5).decideDiscard(state.players[0], state);
    expectDiscard(tile, Suit.FENG, 1);
  });

  it('keeps a paired honor tile and discards the isolated terminal instead', async () => {
    // Same shape but East is a pair (1z1z) instead of an isolated honor.
    const state = openingState('123456789m 12p 4s 55s 9p 1z 1z');
    for (const ai of [new NormalAI(() => 0.5), new HardAI(() => 0.5)]) {
      const tile = await ai.decideDiscard(state.players[0], state);
      expectDiscard(tile, Suit.TONG, 9);
    }
  });

  it('still prefers a safe tile when defending', async () => {
    // Opponent is down to one tile, so defense mode is active. Three 9p
    // are already visible in their discards, making 9p safe while East is
    // unseen.
    const state = openingState();
    const safe9p = createTile(Suit.TONG, 9);
    const threat = {
      ...state.players[1],
      hand: [createTile(Suit.TIAO, 1)],
      discards: [safe9p, { ...safe9p, id: 'safe-9p-2' }, { ...safe9p, id: 'safe-9p-3' }],
    };
    const defending: GameState = {
      ...state,
      players: [state.players[0], threat, state.players[2], state.players[3]],
    };
    for (const ai of [new NormalAI(() => 0.5), new HardAI(() => 0.5)]) {
      const tile = await ai.decideDiscard(defending.players[0], defending);
      expectDiscard(tile, Suit.TONG, 9);
    }
  });
});
