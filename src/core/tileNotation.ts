import { Suit, Tile } from './tile';

/**
 * The single tile-notation boundary for scenarios, logs and tests.
 * Codes: '1m'..'9m' (wan), '1s'..'9s' (tiao), '1p'..'9p' (tong),
 * '1z'..'7z' (feng 1-4, jian 5-7), 'f1'..'f8' (flowers).
 */

const SUIT_LETTERS: Record<string, Suit> = {
  m: Suit.WAN,
  s: Suit.TIAO,
  p: Suit.TONG,
};

/** Format a tile as its compact notation code. */
export function formatTileCode(tile: Tile): string {
  switch (tile.suit) {
    case Suit.WAN:
      return `${tile.value}m`;
    case Suit.TIAO:
      return `${tile.value}s`;
    case Suit.TONG:
      return `${tile.value}p`;
    case Suit.FENG:
      return `${tile.value}z`;
    case Suit.JIAN:
      return `${tile.value + 4}z`;
    case Suit.FLOWER:
      return `f${tile.value}`;
  }
}

interface TileSpec {
  suit: Suit;
  value: number;
}

function parseSuitGroup(digits: string, suitLetter: string, specs: TileSpec[]): void {
  const suit = SUIT_LETTERS[suitLetter];
  for (const digit of digits) {
    const value = Number(digit);
    if (value < 1 || value > 9) {
      throw new Error(`Invalid tile code digit '${digit}' in '${digits}${suitLetter}'`);
    }
    specs.push({ suit, value });
  }
}

function parseHonorGroup(digits: string, specs: TileSpec[]): void {
  for (const digit of digits) {
    const value = Number(digit);
    if (value < 1 || value > 7) {
      throw new Error(`Invalid honor code '${digit}z' (feng 1-4, jian 5-7)`);
    }
    specs.push(value <= 4 ? { suit: Suit.FENG, value } : { suit: Suit.JIAN, value: value - 4 });
  }
}

function parseToken(token: string, specs: TileSpec[]): void {
  if (token.length === 0) return;

  // Grouped expansion covers single tiles too: digits + suit letter
  // ('123m' -> 1m,2m,3m; '55p' -> two 5p; '11z'; '3z').
  const groupMatch = token.match(/^(\d+)([mspz])$/);
  if (groupMatch) {
    const [, digits, suitLetter] = groupMatch;
    if (suitLetter === 'z') {
      parseHonorGroup(digits, specs);
    } else {
      parseSuitGroup(digits, suitLetter, specs);
    }
    return;
  }

  // Individual flower token ('f1'..'f8').
  const flowerMatch = token.match(/^f([1-8])$/);
  if (flowerMatch) {
    specs.push({ suit: Suit.FLOWER, value: Number(flowerMatch[1]) });
    return;
  }

  throw new Error(`Invalid tile token '${token}'`);
}

/**
 * Parse tile notation into tiles. Accepts a single string with space or
 * comma separated tokens, or a list of tokens. A group of digits followed
 * by a suit letter expands to one tile per digit ('123m' -> 1m,2m,3m;
 * '55p' -> two 5p). Throws a clear Error on invalid tokens.
 */
export function parseTiles(input: string | string[]): Tile[] {
  const tokens = Array.isArray(input) ? input : input.split(/[\s,]+/);

  const specs: TileSpec[] = [];
  for (const token of tokens) {
    parseToken(token, specs);
  }

  return specs.map((spec, i) => ({
    id: `parsed-${i}`,
    suit: spec.suit,
    value: spec.value,
  }));
}
