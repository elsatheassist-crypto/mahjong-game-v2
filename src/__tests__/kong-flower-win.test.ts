import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { getAvailableActions, getSelfDrawnActions } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';

/**
 * Sweep regression: an 8th flower arriving as a kong replacement never
 * triggered the flower win (八仙過海). checkFlowerWin runs after the
 * deal and after every human/AI draw, but not after the kong
 * transitions — even though those now compensate replacement flowers
 * into the flower area. Every kong transition must take the same
 * flower-win exit the draw sites take.
 */

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

function sevenFlowers(): Tile[] {
  return Array.from({ length: 7 }, (_, i) => t(Suit.FLOWER, i + 1));
}

// Wall: the kong replacement is a flower (compensated away), then a
// neutral replacement for it.
function wallWithFlowerReplacement(): { tiles: Tile[]; position: number } {
  return {
    tiles: [
      t(Suit.FLOWER, 3),
      t(Suit.TIAO, 9),
      ...Array.from({ length: 20 }, (_, i) => t(Suit.TONG, (i % 9) + 1)),
    ],
    position: 0,
  };
}

// 17-tile hand with a WAN2 暗槓 available.
function createHumanAngangState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];
  const hand = [
    t(Suit.WAN, 2), t(Suit.WAN, 2), t(Suit.WAN, 2), t(Suit.WAN, 2),
    t(Suit.WAN, 1), t(Suit.WAN, 3), t(Suit.WAN, 4), t(Suit.WAN, 5),
    t(Suit.WAN, 6), t(Suit.WAN, 7), t(Suit.WAN, 8),
    t(Suit.TIAO, 1), t(Suit.TIAO, 2), t(Suit.TIAO, 4),
    t(Suit.TONG, 1), t(Suit.TONG, 2), t(Suit.TONG, 4),
  ];
  players[0] = { ...players[0], hand, melds: [], flowers: sevenFlowers() };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 0,
    turnAction: 'discard',
    wall: wallWithFlowerReplacement(),
    players,
  };
}

// Waiting phase: player 1 discarded WAN7 and the human holds three.
function createHumanClaimedKongState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];
  const lastDiscard = t(Suit.WAN, 7);

  players[0] = {
    ...players[0],
    hand: [
      t(Suit.WAN, 7), t(Suit.WAN, 7), t(Suit.WAN, 7),
      t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 3),
      t(Suit.WAN, 4), t(Suit.WAN, 5), t(Suit.WAN, 6),
      t(Suit.TIAO, 1), t(Suit.TIAO, 2), t(Suit.TIAO, 3),
      t(Suit.TONG, 1), t(Suit.TONG, 2), t(Suit.TONG, 3),
      t(Suit.TONG, 5),
    ],
    melds: [],
    flowers: sevenFlowers(),
  };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 0,
    turnAction: 'waiting',
    lastDiscard,
    lastDiscardPlayer: 1,
    discardSequence: [lastDiscard],
    wall: wallWithFlowerReplacement(),
    players,
  };
}

const kongTile = () => t(Suit.WAN, 7);

// AI draw phase: tiles[0] is the drawn WAN7 (upgrades the peng to gang),
// tiles[1] is the replacement — a flower here.
function createAIBugangState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];

  players[1] = {
    ...players[1],
    hand: [
      t(Suit.WAN, 1), t(Suit.WAN, 1), t(Suit.WAN, 1),
      t(Suit.WAN, 2), t(Suit.WAN, 2), t(Suit.WAN, 2),
      t(Suit.WAN, 3), t(Suit.WAN, 3),
      t(Suit.WAN, 5), t(Suit.WAN, 5),
      t(Suit.TIAO, 1), t(Suit.TIAO, 2), t(Suit.TIAO, 3),
    ],
    melds: [
      {
        type: 'peng' as const,
        tiles: [kongTile(), kongTile(), kongTile()],
        source: kongTile(),
      },
    ],
    flowers: sevenFlowers(),
  };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 1,
    turnAction: 'draw',
    wall: {
      tiles: [
        kongTile(),
        t(Suit.FLOWER, 3),
        t(Suit.TIAO, 9),
        ...Array.from({ length: 20 }, (_, i) => t(Suit.TONG, (i % 9) + 1)),
      ],
      position: 0,
    },
    players,
  };
}

// Waiting phase: player 0 discarded WAN7 and the AI holds three.
function createAIClaimedKongState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];
  const lastDiscard = kongTile();

  players[0] = { ...players[0], hand: [], melds: [] };
  players[1] = {
    ...players[1],
    hand: [
      kongTile(), kongTile(), kongTile(),
      t(Suit.WAN, 1), t(Suit.WAN, 1), t(Suit.WAN, 1),
      t(Suit.WAN, 2), t(Suit.WAN, 2), t(Suit.WAN, 2),
      t(Suit.WAN, 3), t(Suit.WAN, 3),
      t(Suit.WAN, 5), t(Suit.WAN, 5),
      t(Suit.TIAO, 1), t(Suit.TIAO, 2), t(Suit.TIAO, 3),
    ],
    melds: [],
    flowers: sevenFlowers(),
  };
  players[2] = { ...players[2], hand: [], melds: [] };
  players[3] = { ...players[3], hand: [], melds: [] };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 1,
    turnAction: 'waiting',
    lastDiscard,
    lastDiscardPlayer: 0,
    discardSequence: [lastDiscard],
    wall: wallWithFlowerReplacement(),
    players,
  };
}

vi.mock('../ai', () => ({
  createAI: () => ({
    decideSelfDrawn: async (
      _player: unknown,
      availableActions: ReturnType<typeof getSelfDrawnActions>,
    ) => {
      const bugang = availableActions.find((a) => a.type === 'gang' && a.meld.source === 'self');
      expect(bugang).toBeDefined();
      return { action: 'meld', meldAction: bugang };
    },
    decideMeld: async (
      _player: unknown,
      availableActions: ReturnType<typeof getAvailableActions>,
    ) => {
      const gang = availableActions.find((a) => a.type === 'gang');
      expect(gang).toBeDefined();
      return { action: 'meld', meldAction: gang };
    },
  }),
}));

describe('flower win on a kong replacement (sweep)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('human 暗槓 whose replacement is the 8th flower wins', () => {
    const state = createHumanAngangState();
    useGameStore.setState({ state, lastDrawnTileId: state.players[0].hand[0].id });

    useGameStore.getState().gangAction();

    const result = useGameStore.getState();
    expect(result.state.players[0].flowers).toHaveLength(8);
    expect(result.state.winner).toBe(0);
    expect(result.state.winType).toBe('flower');
    expect(result.state.phase).toBe(GamePhase.REVEAL);
  });

  it('human 明槓 whose replacement is the 8th flower wins', () => {
    useGameStore.setState({ state: createHumanClaimedKongState() });

    useGameStore.getState().gangAction();

    const result = useGameStore.getState();
    expect(result.state.players[0].flowers).toHaveLength(8);
    expect(result.state.winner).toBe(0);
    expect(result.state.winType).toBe('flower');
    expect(result.state.phase).toBe(GamePhase.REVEAL);
  });

  it('AI 補槓 whose replacement is the 8th flower wins', async () => {
    useGameStore.setState({ state: createAIBugangState(), isAITurn: true });

    await useGameStore.getState().executeAITurn();

    const result = useGameStore.getState();
    expect(result.state.players[1].flowers).toHaveLength(8);
    expect(result.state.winner).toBe(1);
    expect(result.state.winType).toBe('flower');
    expect(result.state.phase).toBe(GamePhase.REVEAL);
  });

  it('AI 明槓 whose replacement is the 8th flower wins', async () => {
    useGameStore.setState({ state: createAIClaimedKongState(), isAITurn: true });

    await useGameStore.getState().executeAITurn();

    const result = useGameStore.getState();
    expect(result.state.players[1].flowers).toHaveLength(8);
    expect(result.state.winner).toBe(1);
    expect(result.state.winType).toBe('flower');
    expect(result.state.phase).toBe(GamePhase.REVEAL);
  });
});
