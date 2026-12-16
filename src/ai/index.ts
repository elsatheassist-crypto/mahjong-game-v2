import { AIAgent, AIDifficulty } from './base';
import { EasyAI } from './easy';
import { NormalAI } from './normal';
import { HardAI } from './hard';

export type { AIAgent, AIDifficulty, AIConfig, AIDecision } from './base';
export { EasyAI } from './easy';
export { NormalAI } from './normal';
export { HardAI } from './hard';

export function createAI(difficulty: AIDifficulty, rng: () => number = Math.random): AIAgent {
  switch (difficulty) {
    case 'easy':
      return new EasyAI(rng);
    case 'normal':
      return new NormalAI(rng);
    case 'hard':
      return new HardAI(rng);
  }
}
