import { ScoreDetail } from './score';

/**
 * Semantic, ordered, JSON-serializable game events. Tests and the CLI
 * consume these; tile contents are recorded as notation codes, never
 * tile ids, so logs stay stable across runs.
 */
export type GameLogEvent =
  | { type: 'game-start'; wallRemaining: number }
  | {
      type: 'draw';
      player: number;
      tile: string;
      wallRemaining: number;
      source: 'wall' | 'kong-replacement';
    }
  | { type: 'flower'; player: number; tiles: string[] }
  | { type: 'discard'; player: number; tile: string }
  | {
      type: 'meld';
      player: number;
      meldType: 'chi' | 'peng' | 'gang' | 'angang';
      tiles: string[];
      from?: number;
    }
  | { type: 'pass'; player: number }
  | { type: 'win'; player: number; winType: 'zimo' | 'dianpao' | 'flower'; discarder?: number }
  | { type: 'score'; player: number; total: number; details: ScoreDetail[] }
  | { type: 'draw-game'; reason: 'eight-piles' | 'wall-empty'; wallRemaining: number }
  | { type: 'game-end'; winner: number | null };
