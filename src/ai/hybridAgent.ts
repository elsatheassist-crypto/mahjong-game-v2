import { GameState } from '../core/game';
import { MeldAction } from '../core/meld';
import { Player } from '../core/player';
import { Tile } from '../core/tile';
import { AIAgent, AIDecision, AIDifficulty } from './base';
import { createAI } from './index';
import { LLMConfig } from './llm/index';
import { createLLMBackedAgent } from './llmAdapter';

/**
 * Which brain answers for one decision kind.
 */
export type HybridMethod = 'algorithm' | 'llm';

/**
 * Per-method routing table for hybrid AI. discard answers decideDiscard,
 * meld answers decideMeld (including ron claims off discards), and hu
 * answers decideSelfDrawn (self-drawn kong upgrades and zimo).
 */
export interface HybridConfig {
  discard: HybridMethod;
  meld: HybridMethod;
  hu: HybridMethod;
}

export const DEFAULT_HYBRID_CONFIG: HybridConfig = {
  discard: 'algorithm',
  meld: 'algorithm',
  hu: 'algorithm',
};

/**
 * An AIAgent that delegates each decision kind to the LLM or the
 * algorithm per the routing table. Without an llmConfig every method
 * falls back to the pure algorithm agent.
 */
export interface HybridAgent extends AIAgent {
  readonly usesLLM: boolean;
}

/**
 * Build one agent from the routing table. Each decision kind is bound
 * once here instead of branching at every call site.
 */
export function createHybridAgent(
  hybridConfig: HybridConfig,
  llmConfig: LLMConfig | null,
  difficulty: AIDifficulty = 'normal'
): HybridAgent {
  const algorithm = createAI(difficulty);
  const llm = llmConfig ? createLLMBackedAgent(llmConfig, difficulty) : null;

  const route = (method: HybridMethod): AIAgent =>
    method === 'llm' && llm !== null ? llm : algorithm;

  const discardAgent = route(hybridConfig.discard);
  const meldAgent = route(hybridConfig.meld);
  const huAgent = route(hybridConfig.hu);

  return {
    config: algorithm.config,
    decideDiscard(player: Player, gameState: GameState): Promise<Tile> {
      return discardAgent.decideDiscard(player, gameState);
    },
    decideMeld(
      player: Player,
      availableActions: MeldAction[],
      gameState: GameState
    ): Promise<AIDecision> {
      return meldAgent.decideMeld(player, availableActions, gameState);
    },
    decideSelfDrawn(
      player: Player,
      availableActions: MeldAction[],
      gameState: GameState
    ): Promise<AIDecision> {
      return huAgent.decideSelfDrawn(player, availableActions, gameState);
    },
    getThinkTime(): number {
      return algorithm.getThinkTime();
    },
    usesLLM:
      llm !== null &&
      (hybridConfig.discard === 'llm' || hybridConfig.meld === 'llm' || hybridConfig.hu === 'llm'),
  };
}

/**
 * Resolve the store's aiMode to one agent for stepAutoTurn. LLM and
 * hybrid modes without an llmConfig resolve to the pure algorithm
 * agent, matching the old per-branch fallback.
 */
export function resolveAgent(
  aiMode: 'algorithm' | 'llm' | 'hybrid',
  options: {
    difficulty?: AIDifficulty;
    llmConfig?: LLMConfig | null;
    hybridConfig?: HybridConfig;
  } = {}
): { agent: AIAgent; usesLLM: boolean } {
  const {
    difficulty = 'normal',
    llmConfig = null,
    hybridConfig = DEFAULT_HYBRID_CONFIG,
  } = options;

  if (aiMode === 'llm') {
    if (llmConfig) {
      return { agent: createLLMBackedAgent(llmConfig, difficulty), usesLLM: true };
    }
    return { agent: createAI(difficulty), usesLLM: false };
  }

  if (aiMode === 'hybrid') {
    const agent = createHybridAgent(hybridConfig, llmConfig, difficulty);
    return { agent, usesLLM: agent.usesLLM };
  }

  return { agent: createAI(difficulty), usesLLM: false };
}
