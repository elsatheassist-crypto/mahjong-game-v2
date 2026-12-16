#!/usr/bin/env node
/**
 * Headless simulation CLI: run seeded auto-play games or a scenario file
 * and print the structured game log to stdout.
 *
 * Usage:
 *   npm run simulate -- --seed 7 --games 3 --difficulty normal
 *   npm run simulate -- --scenario scenarios/score-ron.json
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const args = { seed: 1, games: 1, difficulty: 'hard', scenario: null };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--seed') args.seed = Number(argv[++i]);
    else if (flag === '--games') args.games = Number(argv[++i]);
    else if (flag === '--difficulty') args.difficulty = argv[++i];
    else if (flag === '--scenario') args.scenario = argv[++i];
    else {
      console.error(`Unknown flag: ${flag}`);
      process.exit(2);
    }
  }
  if (!['easy', 'normal', 'hard'].includes(args.difficulty)) {
    console.error(`--difficulty must be easy|normal|hard, got '${args.difficulty}'`);
    process.exit(2);
  }
  if (!Number.isInteger(args.seed) || !Number.isInteger(args.games) || args.games < 1) {
    console.error('--seed and --games must be integers (games >= 1)');
    process.exit(2);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const server = await createServer({
    root: projectRoot,
    server: { middlewareMode: true },
    appType: 'custom',
  });

  try {
    const sim = await server.ssrLoadModule('/src/sim/simulate.ts');
    const log = await server.ssrLoadModule('/src/sim/log.ts');

    const scenarioSpec = args.scenario
      ? JSON.parse(fs.readFileSync(path.resolve(args.scenario), 'utf-8'))
      : null;

    try {
      for (let game = 0; game < args.games; game++) {
        const seed = args.seed + game;

        // Keep stdout clean: AI decision logs and wall noise go to
        // stderr while the simulation runs.
        const originalLog = console.log;
        console.log = (...logArgs) => console.error(...logArgs);
        let result;
        try {
          result = await sim.simulateGame({
            scenario: scenarioSpec ?? undefined,
            seed,
            difficulty: args.difficulty,
          });
        } finally {
          console.log = originalLog;
        }

        if (args.games > 1) {
          console.log(`=== game ${game + 1}/${args.games} (seed ${seed}) ===`);
        }
        console.log(log.formatGameLog(result.events));
        console.log(`outcome: ${JSON.stringify(result.outcome)} steps: ${result.steps}`);
        if (result.state.winScoreBreakdown) {
          console.log(
            `winner score: +${result.state.winScoreBreakdown.total} (${result.state.winScoreBreakdown.details
              .map((d) => `${d.name} ${d.tai}`)
              .join(', ')})`
          );
        }
      }
    } finally {
      await server.close();
    }
  } finally {
    await server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
