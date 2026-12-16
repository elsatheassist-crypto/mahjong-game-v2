import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { createTile, Suit, type Tile } from '../core/tile';
import { formatTileCode } from '../core/tileNotation';
import { useGameStore } from '../stores/gameStore';
import * as aiModule from '../ai';

/**
 * In algorithm mode the store wrapper must release `isAITurn` when the
 * engine's result leaves the game PLAYING on a non-human player with no
 * next scheduled turn — the AI discard error fallback path. The old
 * store's fallbackAIDiscard set `isAITurn: false`; leaving the flag set
 * with no timer wedges the UI on an AI turn that never completes.
 */

function discardState(): GameState {
  const state = createInitialState();
  const players = [...state.players];
  players[1] = {
    ...players[1],
    hand: [createTile(Suit.WAN, 1), createTile(Suit.WAN, 2), createTile(Suit.WAN, 3)],
  };
  return {
    ...state,
    phase: GamePhase.PLAYING,
    currentPlayer: 1,
    turnAction: 'discard',
    players,
  };
}

describe('AI discard fallback releases isAITurn (algorithm mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
    vi.restoreAllMocks();
  });

  it('discards the first tile and clears isAITurn when decideDiscard rejects', async () => {
    const failing = {
      decideDiscard: vi.fn().mockRejectedValue(new Error('AI exploded')),
      decideMeld: vi.fn(),
      decideSelfDrawn: vi.fn(),
      getThinkTime: () => 0,
    };
    vi.spyOn(aiModule, 'createAI').mockReturnValue(failing as never);

    useGameStore.setState({
      state: discardState(),
      aiMode: 'algorithm',
      isAITurn: true,
    });

    await useGameStore.getState().executeAITurn();

    const result = useGameStore.getState();
    // The fallback discarded player 1's first tile and the turn moved to
    // waiting — but no next automatic turn was scheduled.
    expect(result.state.turnAction).toBe('waiting');
    expect(result.state.lastDiscardPlayer).toBe(1);
    expect(result.state.lastDiscard && formatTileCode(result.state.lastDiscard)).toBe('1m');
    expect(result.isAITurn).toBe(false);
  });

  it('still schedules the next turn when a normal discard succeeds', async () => {
    const working = {
      decideDiscard: vi.fn(async (player: { hand: Tile[] }) => player.hand[0]),
      decideMeld: vi.fn(),
      decideSelfDrawn: vi.fn(),
      getThinkTime: () => 0,
    };
    vi.spyOn(aiModule, 'createAI').mockReturnValue(working as never);

    useGameStore.setState({
      state: discardState(),
      aiMode: 'algorithm',
      isAITurn: true,
    });

    await useGameStore.getState().executeAITurn();

    // A successful discard returns a delay, so the loop continues and
    // isAITurn stays set until the game reaches the human.
    const result = useGameStore.getState();
    expect(result.state.lastDiscard && formatTileCode(result.state.lastDiscard)).toBe('1m');
    expect(result.isAITurn).toBe(true);
  });
});
