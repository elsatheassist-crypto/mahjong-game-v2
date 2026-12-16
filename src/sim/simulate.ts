import {
  GamePhase,
  GameState,
  createInitialState,
  settleReveal,
  startGame,
} from '../core/game';
import { GameLogEvent } from '../core/gameLog';
import { getRemainingCount } from '../core/wall';
import { AIAgent, AIDifficulty } from '../ai/base';
import { createAI } from '../ai';
import { createSeededRandom, deriveSeed } from '../core/rng';
import { stepAutoTurn } from '../engine/autoTurn';
import { ScenarioSpec, buildScenarioState } from './scenario';

/**
 * Headless, deterministic full-game simulation on the same auto-turn
 * engine the real game uses.
 */

export interface SimulateOptions {
  scenario?: ScenarioSpec;
  seed?: number;
  difficulty?: AIDifficulty;
  agents?: Partial<Record<number, AIAgent>>;
  maxSteps?: number;
}

export type SimulationOutcome =
  | { kind: 'win'; winner: number; winType: 'zimo' | 'dianpao' | 'flower' }
  | { kind: 'draw'; remaining: number }
  | { kind: 'incomplete' };

export interface SimulationResult {
  state: GameState;
  events: GameLogEvent[];
  outcome: SimulationOutcome;
  steps: number;
}

export async function simulateGame(options: SimulateOptions = {}): Promise<SimulationResult> {
  const seed = options.seed ?? 0;
  const events: GameLogEvent[] = [];

  let state = options.scenario
    ? buildScenarioState(
        // The CLI --seed must reach the scenario's wall padding too when
        // the scenario file does not pin its own seed.
        options.scenario.seed === undefined && options.seed !== undefined
          ? { ...options.scenario, seed: options.seed }
          : options.scenario
      )
    : startGame(createInitialState(), createSeededRandom(seed));

  events.push({ type: 'game-start', wallRemaining: getRemainingCount(state.wall) });

  const agents: Record<number, AIAgent> = {};
  for (let seat = 0; seat < 4; seat++) {
    agents[seat] =
      options.agents?.[seat] ??
      createAI(options.difficulty ?? 'hard', createSeededRandom(deriveSeed(seed, seat)));
  }

  let steps = 0;
  const maxSteps = options.maxSteps ?? 2000;

  while (state.phase === GamePhase.PLAYING) {
    if (steps >= maxSteps) break;

    const step = await stepAutoTurn(state, agents[state.currentPlayer]);
    if (step.state === state) {
      throw new Error(
        `Simulation made no progress at step ${steps} (player ${state.currentPlayer}, phase ${state.turnAction})`
      );
    }
    events.push(...step.events);
    state = step.state;
    steps++;
  }

  let outcome: SimulationOutcome;

  if (state.phase === GamePhase.REVEAL) {
    // The engine logs win/draw events at setWinner time; only the
    // settlement score is added here.
    state = settleReveal(state);
    if (state.winner !== null && state.winScoreBreakdown) {
      events.push({
        type: 'score',
        player: state.winner,
        total: state.winScoreBreakdown.total,
        details: state.winScoreBreakdown.details,
      });
    }
    outcome = outcomeOf(state);
  } else if (state.phase === GamePhase.GAME_OVER) {
    if (state.winner !== null && state.winScoreBreakdown) {
      events.push({
        type: 'score',
        player: state.winner,
        total: state.winScoreBreakdown.total,
        details: state.winScoreBreakdown.details,
      });
    }
    outcome = outcomeOf(state);
  } else {
    outcome = { kind: 'incomplete' };
  }

  // Terminal event: the log always ends with a game-end line. A draw
  // reached through the engine already logged draw-game; a scenario
  // that starts REVEAL/GAME_OVER only gets game-end here.
  events.push({ type: 'game-end', winner: state.winner });

  return { state, events, outcome, steps };
}

function outcomeOf(state: GameState): SimulationOutcome {
  if (state.winner !== null) {
    return {
      kind: 'win',
      winner: state.winner,
      winType: state.winType ?? 'zimo',
    };
  }
  return { kind: 'draw', remaining: getRemainingCount(state.wall) };
}
