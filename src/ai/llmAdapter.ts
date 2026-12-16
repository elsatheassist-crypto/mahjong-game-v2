import { GameState } from '../core/game';
import { MeldAction } from '../core/meld';
import { Player } from '../core/player';
import { Tile } from '../core/tile';
import { AIAgent, AIDifficulty, AIConfig, createAIConfig } from './base';
import { createLLMAgent } from './llm/agent';
import { LLMConfig } from './llm/index';

/**
 * An AIAgent whose decisions come from an LLM. It keeps the LLMAgent's
 * internal fallback to algorithm AI when a call fails or the reply does
 * not match the hand, so the engine sees an agent that never throws.
 * Adapts the LLMAgent's `decide` naming onto the shared AIAgent
 * interface so LLM turns run through stepAutoTurn unchanged.
 */
export interface LLMBackedAgent extends AIAgent {
  readonly usesLLM: true;
}

/**
 * Wrap an LLMAgent as an AIAgent.
 * @param llmConfig - Provider credentials for callLLM
 * @param difficulty - Algorithm difficulty used for the internal fallback and think time
 */
export function createLLMBackedAgent(
  llmConfig: LLMConfig,
  difficulty: AIDifficulty = 'normal'
): LLMBackedAgent {
  const config: AIConfig = createAIConfig(difficulty);
  const llm = createLLMAgent(llmConfig, difficulty);

  return {
    config,
    async decideDiscard(player: Player, gameState: GameState): Promise<Tile> {
      const { tile } = await llm.decide(player, gameState);
      return tile;
    },
    decideMeld(player: Player, availableActions: MeldAction[], gameState: GameState) {
      return llm.decideMeld(player, availableActions, gameState);
    },
    decideSelfDrawn(player: Player, availableActions: MeldAction[], gameState: GameState) {
      return llm.decideSelfDrawn(player, availableActions, gameState);
    },
    getThinkTime(): number {
      return config.thinkTimeMin + Math.random() * (config.thinkTimeMax - config.thinkTimeMin);
    },
    usesLLM: true,
  };
}

/**
 * Whether an agent needs the isLLMThinking flag while it decides.
 */
export function isLLMBacked(agent: AIAgent): agent is LLMBackedAgent {
  return (agent as Partial<LLMBackedAgent>).usesLLM === true;
}
