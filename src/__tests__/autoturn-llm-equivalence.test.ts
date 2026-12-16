import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { getAvailableActions } from '../core/meld';
import { createTile, getTileDisplay, Suit, type Tile } from '../core/tile';
import { stepAutoTurn } from '../engine/autoTurn';
import { createAI } from '../ai';
import { createLLMBackedAgent } from '../ai/llmAdapter';
import { createHybridAgent } from '../ai/hybridAgent';
import { callLLM } from '../ai/llm/providers';

vi.mock('../ai/llm/providers', () => ({
  callLLM: vi.fn(),
}));

const mockCallLLM = vi.mocked(callLLM);
const llmConfig = { provider: 'openrouter' as const, apiKey: 'test-key', model: 'test-model' };

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

function baseState(): GameState {
  return { ...createInitialState(), phase: GamePhase.PLAYING };
}

function discardState(): GameState {
  const base = baseState();
  const players = [...base.players];
  players[1] = {
    ...players[1],
    hand: [t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 3)],
  };
  return { ...base, currentPlayer: 1, turnAction: 'discard', players };
}

function drawState(extraTiles: Tile[] = []): GameState {
  const base = baseState();
  const players = [...base.players];
  players[1] = {
    ...players[1],
    hand: [
      t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 3),
      t(Suit.WAN, 4), t(Suit.WAN, 5), t(Suit.WAN, 6),
      t(Suit.TIAO, 1), t(Suit.TIAO, 2), t(Suit.TIAO, 3),
      t(Suit.TONG, 1), t(Suit.TONG, 2), t(Suit.TONG, 3),
      t(Suit.WAN, 7),
      ...extraTiles,
    ],
  };
  // The wall must stay above the 16-tile draw limit or stepDraw ends the
  // game before any agent decides.
  const wallTiles = [t(Suit.TONG, 9)];
  for (const suit of [Suit.WAN, Suit.TIAO, Suit.TONG]) {
    for (let value = 1; value <= 9; value++) {
      if (wallTiles.length >= 20) break;
      wallTiles.push(t(suit, value));
    }
  }
  return {
    ...base,
    currentPlayer: 1,
    turnAction: 'draw',
    wall: { tiles: wallTiles, position: 0 },
    players,
  };
}

function waitingState(): GameState {
  const base = baseState();
  const players = [...base.players];
  const lastDiscard = t(Suit.WAN, 7);
  players[0] = { ...players[0], hand: [] };
  // Scattered singles: no pair of the discard and no win off it, so the
  // only claim is a chi [5,6,7] from the left neighbor (player 0).
  players[1] = {
    ...players[1],
    hand: [
      t(Suit.WAN, 5), t(Suit.WAN, 6), t(Suit.WAN, 9),
      t(Suit.TIAO, 1), t(Suit.TIAO, 1), t(Suit.TIAO, 3), t(Suit.TIAO, 5),
      t(Suit.TIAO, 7), t(Suit.TIAO, 9),
      t(Suit.TONG, 2), t(Suit.TONG, 4), t(Suit.TONG, 6), t(Suit.TONG, 8),
      t(Suit.TONG, 9),
      t(Suit.FENG, 1), t(Suit.FENG, 2),
    ],
  };
  players[2] = { ...players[2], hand: [] };
  players[3] = { ...players[3], hand: [] };
  return {
    ...base,
    currentPlayer: 1,
    turnAction: 'waiting',
    lastDiscard,
    lastDiscardPlayer: 0,
    discardSequence: [lastDiscard],
    players,
  };
}

// Player 1 (AI) can ron off player 0's WAN7 discard with a completed hand.
function ronWaitingState(): GameState {
  const base = waitingState();
  const players = [...base.players];
  players[1] = {
    ...players[1],
    hand: [
      t(Suit.WAN, 1), t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 2),
      t(Suit.WAN, 3), t(Suit.WAN, 3), t(Suit.TIAO, 1), t(Suit.TIAO, 1),
      t(Suit.TIAO, 2), t(Suit.TIAO, 2), t(Suit.TIAO, 3), t(Suit.TIAO, 3),
      t(Suit.TONG, 1), t(Suit.TONG, 1),
      t(Suit.WAN, 7), t(Suit.WAN, 7),
    ],
  };
  return { ...base, players };
}

describe('autoturn LLM equivalence (issue #37)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('LLM-backed discard falls back to the algorithm choice when callLLM rejects', async () => {
    mockCallLLM.mockRejectedValue(new Error('LLM down'));
    const state = discardState();

    const actual = await stepAutoTurn(state, createLLMBackedAgent(llmConfig, 'normal'));
    const expected = await stepAutoTurn(state, createAI('normal'));

    expect(actual).toEqual(expected);
    expect(actual.state.turnAction).toBe('waiting');
    expect(actual.state.lastDiscardPlayer).toBe(1);
  });

  it('LLM-backed discard plays the tile the LLM names', async () => {
    const state = discardState();
    const wanted = getTileDisplay(state.players[1].hand[1]);
    mockCallLLM.mockResolvedValue({ content: JSON.stringify({ tile_name: wanted, reasoning: 'test' }) });

    const result = await stepAutoTurn(state, createLLMBackedAgent(llmConfig, 'normal'));

    expect(mockCallLLM).toHaveBeenCalledTimes(1);
    expect(result.state.turnAction).toBe('waiting');
    expect(result.state.lastDiscard && getTileDisplay(result.state.lastDiscard)).toBe(wanted);
  });

  it('draw phase without self-drawn actions matches the algorithm transition', async () => {
    const state = drawState();

    const actual = await stepAutoTurn(state, createLLMBackedAgent(llmConfig, 'normal'));
    const expected = await stepAutoTurn(state, createAI('normal'));

    expect(actual).toEqual(expected);
    expect(actual.state.turnAction).toBe('discard');
  });

  it('draw phase with an angang falls back identically when the LLM call fails', async () => {
    mockCallLLM.mockRejectedValue(new Error('LLM down'));
    const state = drawState([t(Suit.WAN, 7), t(Suit.WAN, 7), t(Suit.WAN, 7)]);

    const actual = await stepAutoTurn(state, createLLMBackedAgent(llmConfig, 'normal'));
    const expected = await stepAutoTurn(state, createAI('normal'));

    expect(actual).toEqual(expected);
    expect(actual.state.players[1].melds).toHaveLength(1);
    expect(actual.state.players[1].melds[0].type).toBe('angang');
  });

  it('waiting phase falls back identically when the LLM call fails', async () => {
    mockCallLLM.mockRejectedValue(new Error('LLM down'));
    const state = waitingState();

    const actual = await stepAutoTurn(state, createLLMBackedAgent(llmConfig, 'normal'));
    const expected = await stepAutoTurn(state, createAI('normal'));

    expect(actual).toEqual(expected);
    expect(actual.state.phase).toBe(GamePhase.PLAYING);
  });

  it('waiting phase declares the same ron as the algorithm agent', async () => {
    mockCallLLM.mockRejectedValue(new Error('LLM down'));
    const state = ronWaitingState();

    const actual = await stepAutoTurn(state, createLLMBackedAgent(llmConfig, 'normal'));
    const expected = await stepAutoTurn(state, createAI('normal'));

    expect(actual).toEqual(expected);
    expect(actual.state.phase).toBe(GamePhase.REVEAL);
    expect(actual.state.winner).toBe(1);
    expect(actual.state.winType).toBe('dianpao');
  });

  it('waiting phase applies the meld the LLM chooses', async () => {
    const state = waitingState();
    mockCallLLM.mockResolvedValue({ content: JSON.stringify({ action_index: 1 }) });

    const result = await stepAutoTurn(state, createLLMBackedAgent(llmConfig, 'normal'));

    expect(mockCallLLM).toHaveBeenCalledTimes(1);
    expect(result.state.players[1].melds).toHaveLength(1);
    expect(result.state.turnAction).toBe('discard');
  });

  it('hybrid without llmConfig behaves exactly like the algorithm agent', async () => {
    for (const state of [discardState(), drawState(), waitingState()]) {
      const actual = await stepAutoTurn(
        state,
        createHybridAgent({ discard: 'llm', meld: 'llm', hu: 'llm' }, null, 'normal')
      );
      const expected = await stepAutoTurn(state, createAI('normal'));
      expect(actual).toEqual(expected);
    }
  });

  it('hybrid routes discard to the LLM while meld stays on the algorithm', async () => {
    const state = discardState();
    const wanted = getTileDisplay(state.players[1].hand[2]);
    mockCallLLM.mockResolvedValue({ content: JSON.stringify({ tile_name: wanted, reasoning: 'test' }) });

    const llmDiscard = await stepAutoTurn(
      state,
      createHybridAgent({ discard: 'llm', meld: 'algorithm', hu: 'algorithm' }, llmConfig, 'normal')
    );
    expect(mockCallLLM).toHaveBeenCalledTimes(1);
    expect(llmDiscard.state.lastDiscard && getTileDisplay(llmDiscard.state.lastDiscard)).toBe(wanted);

    mockCallLLM.mockClear();
    const algoDiscard = await stepAutoTurn(
      state,
      createHybridAgent({ discard: 'algorithm', meld: 'algorithm', hu: 'algorithm' }, llmConfig, 'normal')
    );
    const expected = await stepAutoTurn(state, createAI('normal'));
    expect(mockCallLLM).not.toHaveBeenCalled();
    expect(algoDiscard).toEqual(expected);
  });

  it('hybrid meld routing reaches the LLM only for meld claims', async () => {
    const state = waitingState();
    const actions = getAvailableActions(
      state.players[1],
      state.lastDiscard!,
      state.players[0].id,
      state.players[1].id,
      false
    );
    expect(actions.length).toBeGreaterThan(0);
    mockCallLLM.mockResolvedValue({ content: JSON.stringify({ action_index: 1 }) });

    const result = await stepAutoTurn(
      state,
      createHybridAgent({ discard: 'algorithm', meld: 'llm', hu: 'algorithm' }, llmConfig, 'normal')
    );

    expect(mockCallLLM).toHaveBeenCalledTimes(1);
    expect(result.state.players[1].melds).toHaveLength(1);
  });
});
