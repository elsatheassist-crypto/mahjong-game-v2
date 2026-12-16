import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState, GamePhase, type GameState } from '../core/game';
import { createTile, getTileDisplay, Suit, type Tile } from '../core/tile';
import { useGameStore } from '../stores/gameStore';
import { stepAutoTurn } from '../engine/autoTurn';
import { createAI } from '../ai';
import { createLLMBackedAgent } from '../ai/llmAdapter';
import { callLLM } from '../ai/llm/providers';

vi.mock('../ai/llm/providers', () => ({
  callLLM: vi.fn(),
}));

const mockCallLLM = vi.mocked(callLLM);
const llmConfig = { provider: 'openrouter' as const, apiKey: 'test-key', model: 'test-model' };

function t(suit: Suit, value: number): Tile {
  return createTile(suit, value);
}

function discardState(): GameState {
  const base = { ...createInitialState(), phase: GamePhase.PLAYING };
  const players = [...base.players];
  players[1] = {
    ...players[1],
    hand: [t(Suit.WAN, 1), t(Suit.WAN, 2), t(Suit.WAN, 3)],
  };
  return { ...base, currentPlayer: 1, turnAction: 'discard', players };
}

/**
 * The unified executeAITurn routes every aiMode through stepAutoTurn, so
 * the store state must equal a direct engine run with the resolved agent.
 * No rule-branch duplication: the proof is state equality, not call order.
 */
describe('executeAITurn unified path (issue #37)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    vi.useFakeTimers();
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
  });

  afterEach(() => {
    useGameStore.getState().cancelAutoPlay();
    useGameStore.setState(useGameStore.getInitialState(), true);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('llm mode produces the same state as a direct engine run with the LLM-backed agent', async () => {
    mockCallLLM.mockRejectedValue(new Error('LLM down'));
    const state = discardState();
    useGameStore.setState({
      state,
      difficulty: 'normal',
      aiMode: 'llm',
      llmConfig,
      isAITurn: true,
    });

    await useGameStore.getState().executeAITurn();

    const expected = await stepAutoTurn(state, createLLMBackedAgent(llmConfig, 'normal'));
    const result = useGameStore.getState();
    expect(result.state).toEqual(expected.state);
    expect(result.state.turnAction).toBe('waiting');
    expect(result.isLLMThinking).toBe(false);
    expect(result.isAITurn).toBe(true);
  });

  it('llm mode without llmConfig behaves like the algorithm agent', async () => {
    const state = discardState();
    useGameStore.setState({
      state,
      difficulty: 'normal',
      aiMode: 'llm',
      llmConfig: null,
      isAITurn: true,
    });

    await useGameStore.getState().executeAITurn();

    const expected = await stepAutoTurn(state, createAI('normal'));
    const result = useGameStore.getState();
    expect(result.state).toEqual(expected.state);
    expect(result.isLLMThinking).toBe(false);
  });

  it('hybrid mode with null llmConfig falls back to the algorithm path', async () => {
    const state = discardState();
    useGameStore.setState({
      state,
      difficulty: 'normal',
      aiMode: 'hybrid',
      llmConfig: null,
      hybridConfig: { discard: 'llm', meld: 'llm', hu: 'llm' },
      isAITurn: true,
    });

    await useGameStore.getState().executeAITurn();

    const expected = await stepAutoTurn(state, createAI('normal'));
    const result = useGameStore.getState();
    expect(result.state).toEqual(expected.state);
    expect(result.isLLMThinking).toBe(false);
  });

  it('hybrid discard llm consults the LLM end to end', async () => {
    const state = discardState();
    const wanted = getTileDisplay(state.players[1].hand[1]);
    mockCallLLM.mockResolvedValue({ content: JSON.stringify({ tile_name: wanted, reasoning: 'test' }) });
    useGameStore.setState({
      state,
      difficulty: 'normal',
      aiMode: 'hybrid',
      llmConfig,
      hybridConfig: { discard: 'llm', meld: 'algorithm', hu: 'algorithm' },
      isAITurn: true,
    });

    await useGameStore.getState().executeAITurn();

    const result = useGameStore.getState();
    expect(mockCallLLM).toHaveBeenCalledTimes(1);
    expect(result.state.lastDiscard && getTileDisplay(result.state.lastDiscard)).toBe(wanted);
    expect(result.isLLMThinking).toBe(false);
  });

  it('algorithm mode never raises isLLMThinking', async () => {
    const state = discardState();
    useGameStore.setState({
      state,
      difficulty: 'normal',
      aiMode: 'algorithm',
      llmConfig,
      isAITurn: true,
    });

    await useGameStore.getState().executeAITurn();

    const expected = await stepAutoTurn(state, createAI('normal'));
    const result = useGameStore.getState();
    expect(result.state).toEqual(expected.state);
    expect(result.isLLMThinking).toBe(false);
  });
});
