import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  GamePhase,
  performSelfDrawnKong,
  type GameState,
} from '../core/game';
import type { MeldAction } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';

/**
 * Unit tests for the pure self-drawn kong transition shared by the human
 * and AI paths (issue #19: the 補槓 replacement draw lived in three
 * hand-rolled copies and the AI one forgot it).
 */

const WALL_TILES = [createTile(Suit.TONG, 9), createTile(Suit.TONG, 8)];

function createDiscardState(
  hand: Tile[],
  melds: GameState['players'][number]['melds'],
): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];
  players[2] = { ...players[2], hand, melds };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 2,
    turnAction: 'discard',
    wall: { tiles: WALL_TILES, position: 0 },
    players,
  };
}

function fillerHand(count: number): Tile[] {
  return Array.from({ length: count }, (_, i) => createTile(Suit.TIAO, (i % 9) + 1));
}

describe('performSelfDrawnKong', () => {
  it('暗槓: 4 tiles leave the hand, the meld is added, and one replacement is drawn', () => {
    const kongTiles = Array.from({ length: 4 }, () => createTile(Suit.WAN, 2));
    const state = createDiscardState([...kongTiles, ...fillerHand(13)], []);
    const meldAction: MeldAction = {
      type: 'angang',
      tiles: kongTiles,
      meld: { type: 'angang', tiles: kongTiles, source: 'self' },
    };

    const result = performSelfDrawnKong(state, 2, meldAction);
    const player = result.players[2];

    expect(result).not.toBe(state);
    // 17 - 4 konged + 1 replacement = 14 in hand.
    expect(player.hand).toHaveLength(14);
    expect(player.hand.some((t) => t.id === kongTiles[0].id)).toBe(false);
    expect(player.hand.some((t) => t.id === WALL_TILES[0].id)).toBe(true);
    expect(player.melds).toEqual([meldAction.meld]);
    expect(result.wall.position).toBe(1);
    expect(result.turnAction).toBe('discard');
    expect(result.lastAction).toBe('angang');
    expect(result.lastMeldAction).toEqual({
      type: 'gang',
      player: 2,
      tile: kongTiles[0],
    });
    // Pure: the input state is untouched.
    expect(state.players[2].hand).toHaveLength(17);
  });

  it('補槓: the peng is upgraded in place and one replacement is drawn', () => {
    const pengTiles = Array.from({ length: 3 }, () => createTile(Suit.WAN, 7));
    const drawnTile = createTile(Suit.WAN, 7);
    const peng = { type: 'peng' as const, tiles: pengTiles, source: pengTiles[0] };
    const state = createDiscardState([drawnTile, ...fillerHand(13)], [peng]);
    const meldAction: MeldAction = {
      type: 'gang',
      tiles: [drawnTile],
      meld: {
        type: 'gang',
        tiles: [...pengTiles, drawnTile],
        source: 'self',
      },
    };

    const result = performSelfDrawnKong(state, 2, meldAction);
    const player = result.players[2];

    // 14 - 1 konged + 1 replacement = 14 in hand.
    expect(player.hand).toHaveLength(14);
    expect(player.hand.some((t) => t.id === drawnTile.id)).toBe(false);
    expect(player.hand.some((t) => t.id === WALL_TILES[0].id)).toBe(true);
    // The peng is replaced, not complemented.
    expect(player.melds).toHaveLength(1);
    expect(player.melds[0]).toEqual(meldAction.meld);
    expect(result.wall.position).toBe(1);
    expect(result.turnAction).toBe('discard');
    expect(result.lastAction).toBe('gang');
    expect(result.lastMeldAction).toEqual({
      type: 'gang',
      player: 2,
      tile: drawnTile,
    });
  });

  it('stale input returns the same state unchanged', () => {
    const drawnTile = createTile(Suit.WAN, 7);
    const state = createDiscardState([drawnTile, ...fillerHand(13)], []);
    // 補槓 with no matching peng meld.
    const bugang: MeldAction = {
      type: 'gang',
      tiles: [drawnTile],
      meld: {
        type: 'gang',
        tiles: [drawnTile, drawnTile, drawnTile, drawnTile],
        source: 'self',
      },
    };
    expect(performSelfDrawnKong(state, 2, bugang)).toBe(state);

    // A kong outside the discard phase is stale too.
    const kongTiles = Array.from({ length: 4 }, () => createTile(Suit.WAN, 2));
    const angang: MeldAction = {
      type: 'angang',
      tiles: kongTiles,
      meld: { type: 'angang', tiles: kongTiles, source: 'self' },
    };
    const waitingState: GameState = { ...state, turnAction: 'waiting' };
    expect(performSelfDrawnKong(waitingState, 2, angang)).toBe(waitingState);
  });
});
