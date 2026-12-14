import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { getSelfDrawnActions, type MeldAction } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Regression tests for issue #9: the 槓 button was missing in the manual
 * discard phase, so 暗槓 (4 identical tiles in hand) and 補槓 (already
 * ponged + drew the 4th tile) could never be played by hand. These tests
 * cover the store side — gangAction()/gangActionWithOption() in the
 * discard phase — including the replacement draw after a kong.
 */

function createWallWithReplacement(): { tiles: Tile[]; position: number } {
  return {
    tiles: [
      createTile(Suit.TONG, 9),
      createTile(Suit.TONG, 8),
      createTile(Suit.TONG, 7),
    ],
    position: 0,
  };
}

function createDiscardState(
  hand: Tile[],
  melds: GameState['players'][number]['melds'],
  lastDrawnTileId: string | null,
): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];

  players[0] = {
    ...players[0],
    hand,
    melds,
  };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 0,
    turnAction: 'discard',
    wall: createWallWithReplacement(),
    players,
  };
}

function createAngangState(): GameState {
  const hand = [
    createTile(Suit.WAN, 2),
    createTile(Suit.WAN, 2),
    createTile(Suit.WAN, 2),
    createTile(Suit.WAN, 2),
    createTile(Suit.WAN, 1),
    createTile(Suit.WAN, 3),
    createTile(Suit.WAN, 4),
    createTile(Suit.WAN, 5),
    createTile(Suit.WAN, 6),
    createTile(Suit.WAN, 7),
    createTile(Suit.WAN, 8),
    createTile(Suit.TIAO, 1),
    createTile(Suit.TIAO, 2),
    createTile(Suit.TIAO, 4),
    createTile(Suit.TONG, 1),
    createTile(Suit.TONG, 2),
    createTile(Suit.TONG, 4),
  ];

  return createDiscardState(hand, [], hand[0].id);
}

function createBugangState(): GameState {
  const drawnTile = createTile(Suit.WAN, 7);
  const hand = [
    drawnTile,
    createTile(Suit.WAN, 1),
    createTile(Suit.WAN, 3),
    createTile(Suit.WAN, 4),
    createTile(Suit.WAN, 5),
    createTile(Suit.WAN, 6),
    createTile(Suit.WAN, 8),
    createTile(Suit.WAN, 9),
    createTile(Suit.TIAO, 1),
    createTile(Suit.TIAO, 2),
    createTile(Suit.TIAO, 3),
    createTile(Suit.TONG, 1),
    createTile(Suit.FENG, 1),
    createTile(Suit.JIAN, 1),
  ];
  const pengTiles = [
    createTile(Suit.WAN, 7),
    createTile(Suit.WAN, 7),
    createTile(Suit.WAN, 7),
  ];

  return createDiscardState(
    hand,
    [{ type: 'peng', tiles: pengTiles, source: pengTiles[0] }],
    drawnTile.id,
  );
}

function createNoKongState(): GameState {
  const hand = [
    createTile(Suit.WAN, 1),
    createTile(Suit.WAN, 2),
    createTile(Suit.WAN, 3),
    createTile(Suit.WAN, 4),
    createTile(Suit.WAN, 5),
    createTile(Suit.WAN, 6),
    createTile(Suit.WAN, 7),
    createTile(Suit.WAN, 8),
    createTile(Suit.WAN, 9),
    createTile(Suit.TIAO, 1),
    createTile(Suit.TIAO, 2),
    createTile(Suit.TIAO, 3),
    createTile(Suit.TONG, 1),
    createTile(Suit.TONG, 2),
    createTile(Suit.TONG, 3),
    createTile(Suit.FENG, 1),
    createTile(Suit.FENG, 2),
  ];

  return createDiscardState(hand, [], hand[0].id);
}

function createThreeOfAKindState(): GameState {
  const hand = [
    createTile(Suit.WAN, 1),
    createTile(Suit.WAN, 1),
    createTile(Suit.WAN, 1),
    createTile(Suit.WAN, 2),
    createTile(Suit.WAN, 3),
    createTile(Suit.WAN, 4),
    createTile(Suit.WAN, 5),
    createTile(Suit.WAN, 6),
    createTile(Suit.WAN, 7),
    createTile(Suit.WAN, 8),
    createTile(Suit.WAN, 9),
    createTile(Suit.TIAO, 1),
    createTile(Suit.TIAO, 2),
    createTile(Suit.TIAO, 3),
    createTile(Suit.TONG, 1),
    createTile(Suit.TONG, 2),
    createTile(Suit.TONG, 3),
  ];

  return createDiscardState(hand, [], hand[0].id);
}

function createMultiOptionState(): GameState {
  const drawnTile = createTile(Suit.WAN, 2);
  const hand = [
    createTile(Suit.WAN, 1),
    createTile(Suit.WAN, 1),
    createTile(Suit.WAN, 1),
    createTile(Suit.WAN, 1),
    drawnTile,
    createTile(Suit.WAN, 3),
    createTile(Suit.WAN, 4),
    createTile(Suit.WAN, 5),
    createTile(Suit.WAN, 6),
    createTile(Suit.TIAO, 1),
    createTile(Suit.TIAO, 2),
    createTile(Suit.TIAO, 3),
    createTile(Suit.TONG, 1),
    createTile(Suit.TONG, 2),
  ];
  const pengTiles = [
    createTile(Suit.WAN, 2),
    createTile(Suit.WAN, 2),
    createTile(Suit.WAN, 2),
  ];

  return createDiscardState(
    hand,
    [{ type: 'peng', tiles: pengTiles, source: pengTiles[0] }],
    drawnTile.id,
  );
}

function createWaitingGangState(): GameState {
  const lastDiscard = createTile(Suit.WAN, 3);
  const hand = [
    createTile(Suit.WAN, 3),
    createTile(Suit.WAN, 3),
    createTile(Suit.WAN, 3),
    createTile(Suit.WAN, 1),
    createTile(Suit.WAN, 2),
    createTile(Suit.WAN, 4),
    createTile(Suit.WAN, 5),
    createTile(Suit.TIAO, 1),
    createTile(Suit.TIAO, 2),
    createTile(Suit.TIAO, 3),
    createTile(Suit.TONG, 1),
    createTile(Suit.TONG, 1),
    createTile(Suit.TONG, 2),
    createTile(Suit.TONG, 2),
    createTile(Suit.FENG, 1),
    createTile(Suit.FENG, 1),
  ];
  const initialState = createInitialState();
  const players = [...initialState.players];

  players[0] = { ...players[0], hand, melds: [] };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 0,
    turnAction: 'waiting',
    lastDiscard,
    lastDiscardPlayer: 1,
    discardSequence: [lastDiscard],
    wall: createWallWithReplacement(),
    players,
  };
}

describe('self-drawn kong in the discard phase (issue #9)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('should execute 暗槓 via gangAction: 4 tiles leave the hand, a replacement is drawn, still in discard phase', () => {
    const state = createAngangState();
    const replacementTile = state.wall.tiles[0];

    useGameStore.setState({ state, lastDrawnTileId: state.players[0].hand[0].id });
    useGameStore.getState().gangAction();

    const result = useGameStore.getState();
    const human = result.state.players[0];

    expect(result.state.turnAction).toBe('discard');
    expect(result.state.lastAction).toBe('angang');
    expect(human.melds).toHaveLength(1);
    expect(human.melds[0].type).toBe('angang');
    expect(human.melds[0].tiles).toHaveLength(4);
    // 17 - 4 konged + 1 replacement = 14 in hand; 14 + 4 meld tiles = 18 total.
    expect(human.hand).toHaveLength(14);
    expect(human.hand.filter((t) => t.suit === Suit.WAN && t.value === 2)).toHaveLength(0);
    expect(human.hand.some((t) => t.id === replacementTile.id)).toBe(true);
    expect(result.lastDrawnTileId).toBe(replacementTile.id);
    expect(result.state.wall.position).toBe(1);
    // Status text must name the kong tile (二萬), not the replacement
    // tile drawn after the kong (九筒) — previously it showed the latter.
    expect(result.state.lastMeldAction).toEqual({
      type: 'gang',
      player: 0,
      tile: expect.objectContaining({ suit: Suit.WAN, value: 2 }),
    });
  });

  it('should execute 補槓 via gangAction: peng upgrades to gang and a replacement is drawn', () => {
    const state = createBugangState();
    const replacementTile = state.wall.tiles[0];

    useGameStore.setState({ state, lastDrawnTileId: state.players[0].hand[0].id });
    useGameStore.getState().gangAction();

    const result = useGameStore.getState();
    const human = result.state.players[0];

    expect(result.state.turnAction).toBe('discard');
    expect(result.state.lastAction).toBe('gang');
    expect(human.melds).toHaveLength(1);
    expect(human.melds[0].type).toBe('gang');
    expect(human.melds[0].tiles).toHaveLength(4);
    // 14 - 1 (4th tile into the meld) + 1 replacement = 14 in hand; total 18.
    expect(human.hand).toHaveLength(14);
    expect(human.hand.some((t) => t.id === replacementTile.id)).toBe(true);
    expect(result.lastDrawnTileId).toBe(replacementTile.id);
    expect(result.state.wall.position).toBe(1);
    // 補槓 status text still names the kong tile (七萬), not the
    // replacement tile drawn after the kong (九筒).
    expect(result.state.lastMeldAction).toEqual({
      type: 'gang',
      player: 0,
      tile: expect.objectContaining({ suit: Suit.WAN, value: 7 }),
    });
  });

  it('should do nothing when there is no self-drawn kong option', () => {
    const state = createNoKongState();

    useGameStore.setState({ state, lastDrawnTileId: state.players[0].hand[0].id });
    useGameStore.getState().gangAction();

    const result = useGameStore.getState();
    expect(result.state.players[0].melds).toHaveLength(0);
    expect(result.state.players[0].hand).toHaveLength(17);
    expect(result.state.turnAction).toBe('discard');
    expect(result.state.wall.position).toBe(0);
  });

  it('should do nothing with only 3 identical tiles (no 暗槓)', () => {
    const state = createThreeOfAKindState();

    useGameStore.setState({ state, lastDrawnTileId: state.players[0].hand[0].id });
    useGameStore.getState().gangAction();

    const result = useGameStore.getState();
    expect(result.state.players[0].melds).toHaveLength(0);
    expect(result.state.players[0].hand).toHaveLength(17);
    expect(result.state.wall.position).toBe(0);
  });

  it('should not auto-pick when several kong options exist, and should execute the chosen one via gangActionWithOption', () => {
    const state = createMultiOptionState();
    const human = state.players[0];
    const drawnTile = human.hand.find((t) => t.id === state.players[0].hand[4].id) ?? human.hand[4];
    const options = getSelfDrawnActions(human, drawnTile);
    expect(options).toHaveLength(2);

    const angangOption = options.find((o) => o.type === 'angang');
    const gangOption = options.find((o) => o.type === 'gang');
    expect(angangOption).toBeDefined();
    expect(gangOption).toBeDefined();

    // gangAction() alone must not guess between the two options.
    useGameStore.setState({ state, lastDrawnTileId: drawnTile.id });
    useGameStore.getState().gangAction();
    expect(useGameStore.getState().state.players[0].melds).toHaveLength(1);
    expect(useGameStore.getState().state.players[0].melds[0].type).toBe('peng');
    expect(useGameStore.getState().state.players[0].hand).toHaveLength(14);

    // Choosing the 暗槓 executes it (the pre-existing peng stays).
    useGameStore.getState().gangActionWithOption(angangOption as MeldAction);
    let result = useGameStore.getState();
    expect(result.state.players[0].melds).toHaveLength(2);
    expect(result.state.players[0].melds.some((m) => m.type === 'angang')).toBe(true);
    expect(result.state.players[0].melds.some((m) => m.type === 'peng')).toBe(true);
    // 14 - 4 konged + 1 replacement = 11 in hand.
    expect(result.state.players[0].hand).toHaveLength(11);
    expect(result.state.turnAction).toBe('discard');

    // From a fresh state, choosing the 補槓 upgrades the peng instead.
    // (The option object itself is from the earlier state; matching is by
    // tile suit/value, so it still selects the fresh equivalent.)
    const freshState = createMultiOptionState();
    useGameStore.setState({ state: freshState, lastDrawnTileId: freshState.players[0].hand[4].id });
    useGameStore.getState().gangActionWithOption(gangOption as MeldAction);
    result = useGameStore.getState();
    expect(result.state.players[0].melds).toHaveLength(1);
    expect(result.state.players[0].melds[0].type).toBe('gang');
    expect(result.state.players[0].hand).toHaveLength(14);
    expect(result.state.turnAction).toBe('discard');
  });

  it('should ignore a stale gang option that is no longer available', () => {
    const state = createNoKongState();
    const staleTiles = [createTile(Suit.WAN, 5), createTile(Suit.WAN, 5)];
    const staleOption: MeldAction = {
      type: 'angang',
      tiles: [...staleTiles, ...staleTiles],
      meld: { type: 'angang', tiles: [...staleTiles, ...staleTiles], source: 'self' },
    };

    useGameStore.setState({ state, lastDrawnTileId: state.players[0].hand[0].id });
    useGameStore.getState().gangActionWithOption(staleOption);

    const result = useGameStore.getState();
    expect(result.state.players[0].melds).toHaveLength(0);
    expect(result.state.players[0].hand).toHaveLength(17);
    expect(result.state.wall.position).toBe(0);
  });

  it('should still execute 明槓 from a discard in the waiting phase', () => {
    const state = createWaitingGangState();

    useGameStore.setState({ state, lastDrawnTileId: null });
    useGameStore.getState().gangAction();

    const result = useGameStore.getState();
    const human = result.state.players[0];

    expect(result.state.turnAction).toBe('discard');
    expect(human.melds).toHaveLength(1);
    expect(human.melds[0].type).toBe('gang');
    // 16 - 3 claimed + 1 replacement = 14 in hand.
    expect(human.hand).toHaveLength(14);
  });
});
