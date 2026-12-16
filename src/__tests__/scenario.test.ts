import { describe, expect, it } from 'vitest';
import { GamePhase } from '../core/game';
import { Suit, type Tile } from '../core/tile';
import { formatTileCode, parseTiles } from '../core/tileNotation';
import { ScenarioError, buildScenarioState, type ScenarioSpec } from '../sim/scenario';

function codes(tiles: Tile[]): string[] {
  return tiles.map(formatTileCode);
}

describe('tile notation', () => {
  it('round-trips individual tiles of every suit', () => {
    expect(codes(parseTiles('1m 9m 5s 1p 5p'))).toEqual(['1m', '9m', '5s', '1p', '5p']);
    expect(codes(parseTiles('1z 4z'))).toEqual(['1z', '4z']);
    expect(codes(parseTiles('5z 7z'))).toEqual(['5z', '7z']);
    expect(parseTiles('5z')[0].suit).toBe(Suit.JIAN);
    expect(parseTiles('5z')[0].value).toBe(1);
    expect(codes(parseTiles('f1 f8'))).toEqual(['f1', 'f8']);
  });

  it('expands grouped tokens', () => {
    expect(codes(parseTiles('123m'))).toEqual(['1m', '2m', '3m']);
    expect(codes(parseTiles('55p'))).toEqual(['5p', '5p']);
    expect(codes(parseTiles('11z'))).toEqual(['1z', '1z']);
    expect(codes(parseTiles('12345677z'))).toEqual([
      '1z', '2z', '3z', '4z', '5z', '6z', '7z', '7z',
    ]);
  });

  it('accepts comma separated groups and token lists', () => {
    expect(codes(parseTiles('123m,456p'))).toEqual(['1m', '2m', '3m', '4p', '5p', '6p']);
    expect(codes(parseTiles(['1m', '55s']))).toEqual(['1m', '5s', '5s']);
  });

  it('rejects invalid tokens with a clear error', () => {
    expect(() => parseTiles('x9')).toThrow(/Invalid tile token 'x9'/);
    expect(() => parseTiles('10m')).toThrow(/Invalid tile code digit '0'/);
    expect(() => parseTiles('9z')).toThrow(/Invalid honor code '9z'/);
    expect(() => parseTiles('f9')).toThrow(/Invalid tile token 'f9'/);
  });
});

describe('buildScenarioState', () => {
  it('applies hands, melds and a waiting discard', () => {
    const state = buildScenarioState({
      players: [
        { hand: '123m 456m 789m 123p 55s 4s 6s' },
        { melds: [{ type: 'peng', tiles: '333p' }] },
      ],
      currentPlayer: 1,
      turnAction: 'waiting',
      lastDiscard: '5s',
      lastDiscardPlayer: 0,
    });

    expect(state.phase).toBe(GamePhase.PLAYING);
    expect(state.currentPlayer).toBe(1);
    expect(state.turnAction).toBe('waiting');
    expect(state.players[0].hand).toHaveLength(16);
    expect(state.players[1].melds[0].type).toBe('peng');
    expect(formatTileCode(state.players[1].melds[0].source as Tile)).toBe('3p');
    expect(state.lastDiscard).not.toBeNull();
    expect(formatTileCode(state.lastDiscard!)).toBe('5s');
    expect(state.lastDiscardPlayer).toBe(0);
    expect(state.discardSequence).toHaveLength(1);
  });

  it('keeps wall front order and pads with the remaining deck', () => {
    const state = buildScenarioState({
      players: [{ hand: '123m 456m 789m 123p 55s 4s 6s' }],
      wall: '9m 8m 7m',
      seed: 3,
    });

    expect(state.wall.position).toBe(0);
    expect(codes(state.wall.tiles.slice(0, 3))).toEqual(['9m', '8m', '7m']);
    // Full deck is 144 tiles; the scenario consumed 16 hand tiles. The
    // wall holds its own 3 front tokens plus the remaining 125 copies.
    expect(state.wall.tiles).toHaveLength(144 - 16);
    for (const tile of state.wall.tiles.slice(3)) {
      expect(tile.suit).toBeDefined();
    }
  });

  it('builds identically on repeated calls', () => {
    const spec: ScenarioSpec = {
      players: [{ hand: '123m 456m 789m 123p 55s 4s 6s' }],
      wall: '9m 8m 7m',
      seed: 5,
    };

    const layout = (s: ReturnType<typeof buildScenarioState>) =>
      JSON.stringify({
        hands: s.players.map(p => p.hand.map(t => `${t.suit}-${t.value}`)),
        wall: s.wall.tiles.map(t => `${t.suit}-${t.value}`),
      });

    expect(layout(buildScenarioState(spec))).toBe(layout(buildScenarioState(spec)));
  });

  it('rejects more than 4 copies of a tile', () => {
    expect(() =>
      buildScenarioState({ players: [{ hand: '5555m 5m' }] })
    ).toThrow(ScenarioError);
    expect(() =>
      buildScenarioState({ players: [{ hand: '55555m' }] })
    ).toThrow(ScenarioError);
  });

  it('rejects more than 1 copy of a flower', () => {
    expect(() =>
      buildScenarioState({ players: [{ flowers: 'f1', hand: 'f1 2m' }] })
    ).toThrow(ScenarioError);
  });

  it('expands grouped tokens inside array inputs', () => {
    const state = buildScenarioState({ players: [{ hand: ['123m', '456m'] }] });

    expect(state.players[0].hand).toHaveLength(6);
    expect(codes(state.players[0].hand)).toEqual(['1m', '2m', '3m', '4m', '5m', '6m']);
  });

  it('rejects more than 4 players', () => {
    // The tuple type caps at 4 seats; the runtime guard is for JSON input.
    const fivePlayers = [{}, {}, {}, {}, {}] as unknown as ScenarioSpec['players'];
    expect(() =>
      buildScenarioState({ players: fivePlayers })
    ).toThrow(/players/);
  });

  it('rejects currentPlayer outside 0..3', () => {
    expect(() => buildScenarioState({ currentPlayer: 4 })).toThrow(/currentPlayer/);
    expect(() => buildScenarioState({ currentPlayer: -1 })).toThrow(/currentPlayer/);
  });

  it('rejects lastDiscardPlayer outside 0..3', () => {
    expect(() =>
      buildScenarioState({
        turnAction: 'waiting',
        lastDiscard: '5s',
        lastDiscardPlayer: 5,
      })
    ).toThrow(/lastDiscardPlayer/);
  });

  it('counts discardSequence tiles against the tile supply', () => {
    expect(() =>
      buildScenarioState({ players: [{ hand: '1111m' }], discardSequence: '1m' })
    ).toThrow(ScenarioError);
    expect(() =>
      buildScenarioState({ players: [{ hand: '111m' }], discardSequence: '1m' })
    ).not.toThrow();
  });

  it('rejects a waiting scenario without lastDiscard', () => {
    expect(() =>
      buildScenarioState({ currentPlayer: 1, turnAction: 'waiting', lastDiscardPlayer: 0 })
    ).toThrow(ScenarioError);
    expect(() =>
      buildScenarioState({
        currentPlayer: 1,
        turnAction: 'waiting',
        lastDiscard: '5s',
      })
    ).toThrow(ScenarioError);
  });

  it('supports a REVEAL scenario with a 17-tile hand', () => {
    const state = buildScenarioState({
      players: [{ hand: '123m 456m 789m 123p 456p 55s' }],
      phase: GamePhase.REVEAL,
      winner: 0,
      winType: 'zimo',
    });

    expect(state.phase).toBe(GamePhase.REVEAL);
    expect(state.players[0].hand).toHaveLength(17);
    expect(state.winner).toBe(0);
    expect(state.winType).toBe('zimo');
  });
});
