import { ActionType, GamePhase, GameState } from '../core/game';
import { Meld, MeldType, Player, PlayerSeat, createPlayer, sortHand } from '../core/player';
import { Suit, Tile } from '../core/tile';
import { parseTiles } from '../core/tileNotation';
import { createSeededRandom } from '../core/rng';
import { createFullDeck } from '../core/wall';

/**
 * Scenario definitions for headless simulations: hands, melds, draw
 * order. All notation parsing and validation happens here at this
 * boundary; core code trusts the built state.
 */

export type TileToken = string | { suit: Suit; value: number };

/** Hands, discards and walls accept notation strings, token lists, or both. */
export type TileInput = string | string[] | TileToken[];

export interface MeldSpec {
  type: MeldType;
  tiles: TileInput;
  source?: 'self' | 'discard';
}

export interface PlayerSpec {
  hand?: TileInput;
  melds?: MeldSpec[];
  discards?: TileInput;
  flowers?: TileInput;
  isHuman?: boolean;
  score?: number;
}

export interface ScenarioSpec {
  players?: [PlayerSpec?, PlayerSpec?, PlayerSpec?, PlayerSpec?];
  /** Draw order: the front of the wall, drawn first. */
  wall?: TileInput;
  seed?: number;
  phase?: GamePhase;
  currentPlayer?: number;
  turnAction?: 'draw' | 'discard' | 'waiting';
  lastDiscard?: TileToken;
  lastDiscardPlayer?: number;
  lastAction?: ActionType;
  winner?: number | null;
  winType?: 'zimo' | 'dianpao' | 'flower' | null;
  discardSequence?: TileInput;
  round?: number;
  wind?: PlayerSeat;
}

/** A scenario spec is invalid (bad token, supply, or waiting setup). */
export class ScenarioError extends Error {}

interface TileSpec {
  suit: Suit;
  value: number;
}

const SEATS: PlayerSeat[] = ['east', 'south', 'west', 'north'];

function toSpecs(input: TileInput): TileSpec[] {
  if (typeof input === 'string') {
    return parseTiles(input).map(t => ({ suit: t.suit, value: t.value }));
  }
  const specs: TileSpec[] = [];
  for (const token of input) {
    if (typeof token === 'string') {
      // Array entries accept the same grouped notation as a whole
      // string ('123m' expands to three tiles).
      specs.push(...parseTiles(token).map(t => ({ suit: t.suit, value: t.value })));
    } else {
      specs.push({ suit: token.suit, value: token.value });
    }
  }
  return specs;
}

function tileKey(spec: TileSpec): string {
  return `${spec.suit}-${spec.value}`;
}

/** Validate supply: <=4 of each non-flower, <=1 of each flower. */
function validateSupply(specs: TileSpec[]): void {
  const counts = new Map<string, { count: number; spec: TileSpec }>();
  for (const spec of specs) {
    const key = tileKey(spec);
    const entry = counts.get(key) ?? { count: 0, spec };
    entry.count++;
    counts.set(key, entry);
  }
  for (const [key, { count, spec }] of counts) {
    const limit = spec.suit === Suit.FLOWER ? 1 : 4;
    if (count > limit) {
      throw new ScenarioError(
        `Tile supply exceeded: ${count} copies of ${key} (limit ${limit})`
      );
    }
  }
}

/**
 * Build a ready-to-run GameState from a scenario spec. Tile ids are
 * deterministic (s1, s2, ... in allocation order) and there is no
 * randomness when the wall or hands are given: wall tokens are the
 * front of the draw order, and the remaining deck copies are appended
 * behind them, shuffled with the seeded rng from spec.seed ?? 0.
 */
export function buildScenarioState(spec: ScenarioSpec): GameState {
  if (spec.players && spec.players.length > 4) {
    throw new ScenarioError(`players has ${spec.players.length} entries, at most 4 seats exist`);
  }
  if (
    spec.currentPlayer !== undefined &&
    (!Number.isInteger(spec.currentPlayer) || spec.currentPlayer < 0 || spec.currentPlayer > 3)
  ) {
    throw new ScenarioError(`currentPlayer ${spec.currentPlayer} is outside 0..3`);
  }
  if (
    spec.lastDiscardPlayer !== undefined &&
    (!Number.isInteger(spec.lastDiscardPlayer) ||
      spec.lastDiscardPlayer < 0 ||
      spec.lastDiscardPlayer > 3)
  ) {
    throw new ScenarioError(`lastDiscardPlayer ${spec.lastDiscardPlayer} is outside 0..3`);
  }

  const playerSpecs = SEATS.map((_, i) => spec.players?.[i]);

  const hands: TileSpec[][] = [];
  const meldLists: { type: MeldType; tiles: TileSpec[]; selfSource: boolean }[][] = [];
  const discardLists: TileSpec[][] = [];
  const flowerLists: TileSpec[][] = [];

  for (const playerSpec of playerSpecs) {
    hands.push(playerSpec?.hand ? toSpecs(playerSpec.hand) : []);
    meldLists.push(
      (playerSpec?.melds ?? []).map(meld => ({
        type: meld.type,
        tiles: toSpecs(meld.tiles),
        selfSource: meld.source === 'self',
      }))
    );
    discardLists.push(playerSpec?.discards ? toSpecs(playerSpec.discards) : []);
    flowerLists.push(playerSpec?.flowers ? toSpecs(playerSpec.flowers) : []);
  }

  const turnAction = spec.turnAction ?? 'discard';
  const lastDiscardSpec = spec.lastDiscard === undefined ? null : toSpecs([spec.lastDiscard])[0];
  if (turnAction === 'waiting' && (lastDiscardSpec === null || spec.lastDiscardPlayer === undefined)) {
    throw new ScenarioError("A 'waiting' scenario needs lastDiscard and lastDiscardPlayer");
  }

  const wallSpecs = spec.wall ? toSpecs(spec.wall) : [];
  const discardSequenceSpecs =
    spec.discardSequence !== undefined ? toSpecs(spec.discardSequence) : [];

  validateSupply([
    ...hands.flat(),
    ...meldLists.flat().map(m => m.tiles).flat(),
    ...discardLists.flat(),
    ...flowerLists.flat(),
    ...(lastDiscardSpec ? [lastDiscardSpec] : []),
    ...wallSpecs,
    ...discardSequenceSpecs,
  ]);

  // Padding: remaining copies of the full deck, seeded shuffle.
  const used = new Map<string, number>();
  const countUsed = (s: TileSpec) => used.set(tileKey(s), (used.get(tileKey(s)) ?? 0) + 1);
  hands.flat().forEach(countUsed);
  meldLists.flat().flatMap(m => m.tiles).forEach(countUsed);
  discardLists.flat().forEach(countUsed);
  flowerLists.flat().forEach(countUsed);
  if (lastDiscardSpec) countUsed(lastDiscardSpec);
  wallSpecs.forEach(countUsed);
  discardSequenceSpecs.forEach(countUsed);

  const deckSpecs: TileSpec[] = [];
  for (const suit of [Suit.WAN, Suit.TIAO, Suit.TONG]) {
    for (let value = 1; value <= 9; value++) {
      for (let i = 0; i < 4; i++) deckSpecs.push({ suit, value });
    }
  }
  for (let value = 1; value <= 4; value++) {
    for (let i = 0; i < 4; i++) deckSpecs.push({ suit: Suit.FENG, value });
  }
  for (let value = 1; value <= 3; value++) {
    for (let i = 0; i < 4; i++) deckSpecs.push({ suit: Suit.JIAN, value });
  }
  for (let value = 1; value <= 8; value++) {
    deckSpecs.push({ suit: Suit.FLOWER, value });
  }

  const remaining = deckSpecs.filter(s => {
    const key = tileKey(s);
    const left = used.get(key) ?? 0;
    if (left > 0) {
      used.set(key, left - 1);
      return false;
    }
    return true;
  });

  const rng = createSeededRandom(spec.seed ?? 0);
  for (let i = remaining.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
  }

  // Deterministic tile ids in allocation order.
  let nextId = 0;
  const allocate = (s: TileSpec): Tile => {
    nextId++;
    return { id: `s${nextId}`, suit: s.suit, value: s.value };
  };

  const players: Player[] = [];
  const materializedDiscards: Tile[][] = [];
  for (let i = 0; i < SEATS.length; i++) {
    const playerSpec = playerSpecs[i];
    const hand = sortHand(hands[i].map(allocate));
    const melds: Meld[] = meldLists[i].map(meld => {
      const tiles = meld.tiles.map(allocate);
      return {
        type: meld.type,
        tiles,
        source: meld.selfSource ? 'self' : tiles[0],
      };
    });
    const discards = discardLists[i].map(allocate);
    materializedDiscards.push(discards);
    players.push({
      ...createPlayer(SEATS[i], playerSpec?.isHuman ?? i === 0),
      hand,
      melds,
      discards,
      flowers: flowerLists[i].map(allocate),
      score: playerSpec?.score ?? 0,
    });
  }

  const lastDiscardTile = lastDiscardSpec ? allocate(lastDiscardSpec) : null;

  const wallTiles = [...wallSpecs, ...remaining].map(allocate);

  let discardSequence: Tile[];
  if (spec.discardSequence !== undefined) {
    discardSequence = discardSequenceSpecs.map(allocate);
  } else {
    discardSequence = [...materializedDiscards.flat()];
    if (lastDiscardTile) discardSequence.push(lastDiscardTile);
  }

  return {
    phase: spec.phase ?? GamePhase.PLAYING,
    currentPlayer: spec.currentPlayer ?? 0,
    wall: { tiles: wallTiles, position: 0 },
    players,
    lastDiscard: lastDiscardTile,
    lastDiscardPlayer: spec.lastDiscardPlayer ?? null,
    winner: spec.winner ?? null,
    winType: spec.winType ?? null,
    round: spec.round ?? 1,
    turnAction,
    wind: spec.wind ?? 'east',
    discardSequence,
    lastMeldAction: undefined,
    winScoreBreakdown: undefined,
    ...(spec.lastAction !== undefined ? { lastAction: spec.lastAction } : {}),
  };
}
