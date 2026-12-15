import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, GamePhase, playerChi, playerPeng, type GameState } from '../core/game';
import { getAvailableActions } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';
import * as aiModule from '../ai';

/**
 * Regression tests for issue #31: after claiming 碰/吃 the human (and AI)
 * could declare a zimo win — collecting the 自摸 tai on a hand actually
 * completed off another player's discard. A zimo is only legitimate when
 * a self-drawn tile is pending: right after a draw, or right after a
 * kong's replacement draw. Claims leave no pending self-drawn tile, so
 * no zimo may be declared.
 */

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

// 4 sets + pair = 14 tiles.
function fourSetsAndPair(): Tile[] {
  return [
    t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 3),
    t(Suit.WAN, 4), t(Suit.WAN, 5), t(Suit.WAN, 6),
    t(Suit.TIAO, 1), t(Suit.TIAO, 2), t(Suit.TIAO, 3),
    t(Suit.TONG, 1), t(Suit.TONG, 2), t(Suit.TONG, 3),
    t(Suit.TONG, 5), t(Suit.TONG, 5),
  ];
}

/**
 * Waiting phase: player 1 discarded WAN7; the human holds 4 sets + pair
 * + WAN7×2 (16 tiles), so both ron (hand + discard wins) and peng are
 * available on the same tile.
 */
function createClaimableWinningState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];
  const lastDiscard = t(Suit.WAN, 7);

  players[0] = {
    ...players[0],
    hand: [...fourSetsAndPair(), t(Suit.WAN, 7), t(Suit.WAN, 7)],
    melds: [],
  };

  return {
    ...initialState,
    phase: GamePhase.PLAYING,
    currentPlayer: 0,
    turnAction: 'waiting',
    lastDiscard,
    lastDiscardPlayer: 1,
    discardSequence: [lastDiscard],
    players,
  };
}

describe('no zimo after a claim (issue #31)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('playerPeng and playerChi record their action as lastAction', () => {
    const state = createClaimableWinningState();
    const pengState = playerPeng(state, 0, [state.players[0].hand[14].id, state.players[0].hand[15].id], [
      t(Suit.WAN, 7), t(Suit.WAN, 7), t(Suit.WAN, 7),
    ]);
    expect(pengState.lastAction).toBe('peng');

    const chiState = playerChi(state, 0, [state.players[0].hand[14].id, state.players[0].hand[15].id], [
      t(Suit.WAN, 5), t(Suit.WAN, 6), t(Suit.WAN, 7),
    ]);
    expect(chiState).not.toBe(state);
    expect(chiState.lastAction).toBe('chi');
  });

  it('winAction refuses to declare a zimo right after peng', () => {
    useGameStore.setState({ state: createClaimableWinningState(), isAITurn: false });
    // Decline the ron; claim peng instead. The resulting hand is
    // complete, but the completing tile came from a discard.
    useGameStore.getState().pengAction();

    const afterPeng = useGameStore.getState().state;
    expect(afterPeng.turnAction).toBe('discard');
    expect(afterPeng.currentPlayer).toBe(0);

    useGameStore.getState().winAction();

    // Today this declares winner 0 / zimo with the 自摸 tai.
    expect(useGameStore.getState().state.winner).toBeNull();
  });

  it('the assist does not hint 胡牌 right after peng', () => {
    useGameStore.setState({
      state: createClaimableWinningState(),
      assistMode: 'hint',
      humanAiMode: 'algorithm',
    });
    useGameStore.getState().pengAction();
    useGameStore.getState().startHumanAssistIfNeeded();

    // Today the zimo short-circuit fires and hints 胡牌.
    expect(useGameStore.getState().currentHint?.action).not.toBe('胡牌');
  });

  it('the AI does not declare a zimo after penging a ron-able discard', async () => {
    const mockAI = {
      decideDiscard: vi.fn(),
      decideMeld: vi.fn().mockImplementation(
        async (_player: unknown, availableActions: ReturnType<typeof getAvailableActions>) => {
          const peng = availableActions.find((a) => a.type === 'peng');
          expect(peng).toBeDefined();
          return { action: 'meld', meldAction: peng };
        },
      ),
      decideSelfDrawn: vi.fn(),
    };
    vi.spyOn(aiModule, 'createAI').mockReturnValue(mockAI as never);

    const state = createClaimableWinningState();
    const players = [...state.players];
    // Hand the waiting state to player 1 (the AI) instead of the human.
    players[1] = { ...players[1], hand: [...fourSetsAndPair(), t(Suit.WAN, 7), t(Suit.WAN, 7)], melds: [] };
    players[0] = { ...players[0], hand: [], melds: [] };
    useGameStore.setState({
      state: { ...state, currentPlayer: 1, players, lastDiscardPlayer: 0 },
      isAITurn: true,
    });

    await useGameStore.getState().executeAITurn();

    // Today the after-meld check declares winner 1 / zimo.
    expect(useGameStore.getState().state.winner).toBeNull();
    vi.restoreAllMocks();
  });
});
