import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { getAvailableActions } from '../core/meld';
import { createTile, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';
import * as aiModule from '../ai';

/**
 * Sweep regression: the waiting-phase meld decision resolves onto the
 * closure snapshot `state` that executeAITurn captured at entry. When
 * the game moves on while the AI is deciding, the stale decision is
 * applied to the old state and set() overwrites the fresh one — undoing
 * whatever happened in between. The discard-LLM path already re-reads
 * get().state after its await; the meld path must too and abandon a
 * decision that no longer applies.
 */

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

// Player 1 (AI) may claim player 0's WAN7 discard with a peng.
function createWaitingState(): GameState {
  const initialState = createInitialState();
  const players = [...initialState.players];
  const lastDiscard = t(Suit.WAN, 7);

  players[0] = { ...players[0], hand: [], melds: [] };
  players[1] = {
    ...players[1],
    hand: [
      t(Suit.WAN, 1), t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 2),
      t(Suit.WAN, 3), t(Suit.WAN, 3), t(Suit.TIAO, 1), t(Suit.TIAO, 1),
      t(Suit.TIAO, 2), t(Suit.TIAO, 2), t(Suit.TIAO, 3), t(Suit.TIAO, 3),
      t(Suit.TONG, 1), t(Suit.TONG, 1),
      t(Suit.WAN, 7), t(Suit.WAN, 7),
    ],
    melds: [],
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
    players,
  };
}

describe('stale AI meld decisions are abandoned (sweep)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  it('a meld decision that resolves after the state moved on is discarded', async () => {
    let resolveDecision!: (decision: unknown) => void;
    const pendingDecision = new Promise((resolve) => {
      resolveDecision = resolve;
    });
    const mockAI = {
      decideDiscard: vi.fn(),
      decideMeld: vi.fn().mockReturnValue(pendingDecision),
      decideSelfDrawn: vi.fn(),
    };
    vi.spyOn(aiModule, 'createAI').mockReturnValue(mockAI as never);

    const state = createWaitingState();
    useGameStore.setState({ state, isAITurn: true });

    const turnPromise = useGameStore.getState().executeAITurn();
    expect(mockAI.decideMeld).toHaveBeenCalled();

    // The game moves on while the AI is still deciding.
    const movedOn: GameState = {
      ...state,
      currentPlayer: 0,
      turnAction: 'draw',
      lastDiscard: null,
      lastDiscardPlayer: null,
    };
    useGameStore.setState({ state: movedOn });

    // Now the stale decision arrives, still wanting the peng.
    const availableActions = mockAI.decideMeld.mock.calls[0][1] as ReturnType<typeof getAvailableActions>;
    const peng = availableActions.find((a) => a.type === 'peng');
    expect(peng).toBeDefined();
    resolveDecision({ action: 'meld', meldAction: peng });
    await turnPromise;

    const result = useGameStore.getState();
    // The stale decision must not overwrite the state that moved on.
    expect(result.state).toEqual(movedOn);
    expect(result.state.players[1].melds).toHaveLength(0);
    expect(result.state.currentPlayer).toBe(0);
    // The AI turn is over; the human is to act.
    expect(result.isAITurn).toBe(false);

    vi.restoreAllMocks();
  });
});
