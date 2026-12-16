import { Tile, Suit, isSameTile } from './tile';
import { Wall, createWall, drawTile, drawMultipleTiles, getRemainingCount } from './wall';
import { Player, PlayerSeat, createPlayer, addTileToHand, discardTile, sortHand } from './player';
import { canChi, canPeng, MeldAction } from './meld';
import { canWinByClaimingDiscard } from './win';
import { ScoreBreakdown, calculateScoreBreakdown } from './score';

export enum GamePhase {
  INIT = 'init',
  DEALING = 'dealing',
  PLAYING = 'playing',
  WAITING = 'waiting',
  REVEAL = 'reveal',
  GAME_OVER = 'game_over',
}

export type ActionType = 'draw' | 'discard' | 'chi' | 'peng' | 'gang' | 'hu' | 'pass' | 'angang';

export interface GameState {
  phase: GamePhase;
  currentPlayer: number;
  wall: Wall;
  players: Player[];
  lastDiscard: Tile | null;
  lastDiscardPlayer: number | null;
  winner: number | null;
  winType: 'zimo' | 'dianpao' | 'flower' | null;
  round: number;
  turnAction: 'draw' | 'discard' | 'waiting';
  wind: PlayerSeat;
  lastAction?: ActionType;
  discardSequence: Tile[];
  lastMeldAction?: {
    type: 'chi' | 'peng' | 'gang' | 'hu';
    player: number;
    tile: Tile;
    discardedTile?: Tile;
  };
  winScoreBreakdown?: ScoreBreakdown;
}

export function compensateFlowers(state: GameState): GameState {
  console.log('Compensating flowers...');
  const players = [...state.players];
  let wall = state.wall;
  let hasFlower = true;

  while (hasFlower) {
    hasFlower = false;
    for (let i = 0; i < 4; i++) {
      const player = players[i];
      const flowerTiles = player.hand.filter(t => t.suit === Suit.FLOWER);

      if (flowerTiles.length > 0) {
        console.log(`Player ${i} has flowers:`, flowerTiles.length);
        hasFlower = true;
        const nonFlowerHand = player.hand.filter(t => t.suit !== Suit.FLOWER);
        const newFlowers = [...player.flowers, ...flowerTiles];

        let updatedHand = nonFlowerHand;
        let updatedWall = wall;
        for (let j = 0; j < flowerTiles.length; j++) {
          const drawResult = drawTile(updatedWall);
          if (drawResult.tile) {
            updatedHand = [...updatedHand, drawResult.tile];
            updatedWall = drawResult.wall;
          }
        }

        players[i] = {
          ...player,
          hand: sortHand(updatedHand),
          flowers: newFlowers,
        };
        wall = updatedWall;
      }
    }
  }

  return { ...state, players, wall };
}

export function checkFlowerWin(state: GameState): { winner: number | null; winType: 'flower' | null; discarder?: number | null } {
  const totalFlowers = state.players.reduce((sum, p) => sum + p.flowers.length, 0);

  for (let i = 0; i < 4; i++) {
    const playerFlowerCount = state.players[i].flowers.length;

    // 八仙過海：8 張花牌
    if (playerFlowerCount === 8) {
      return { winner: i, winType: 'flower', discarder: null };
    }

    // 七搶一：7 張花牌，且其他三人共有 1 張
    if (playerFlowerCount === 7 && totalFlowers === 8) {
      // 找出持有那 1 張花牌的玩家（放銃者）
      let discarder: number | null = null;
      for (let j = 0; j < 4; j++) {
        if (j !== i && state.players[j].flowers.length === 1) {
          discarder = j;
          break;
        }
      }
      return { winner: i, winType: 'flower', discarder };
    }
  }

  return { winner: null, winType: null };
}

export function createInitialState(): GameState {
  const seats: PlayerSeat[] = ['east', 'south', 'west', 'north'];
  const players = seats.map((seat, index) => createPlayer(seat, index === 0));

  return {
    phase: GamePhase.INIT,
    currentPlayer: 0,
    wall: createWall(),
    players,
    lastDiscard: null,
    lastDiscardPlayer: null,
    winner: null,
    winType: null,
    round: 1,
    turnAction: 'draw',
    wind: 'east',
    discardSequence: [],
    lastMeldAction: undefined,
    winScoreBreakdown: undefined,
  };
}

export function startGame(state: GameState, rng: () => number = Math.random): GameState {
  let wall = createWall(rng);
  const players = [...state.players];

  // Reset all players
  for (let i = 0; i < 4; i++) {
    players[i] = {
      ...players[i],
      hand: [],
      melds: [],
      discards: [],
      flowers: [],
    };
  }

  // Deal: dealer gets 17 tiles (1 + 16), others get 16 tiles
  for (let i = 0; i < 4; i++) {
    const count = i === 0 ? 17 : 16;
    const result = drawMultipleTiles(wall, count);
    const flowerCount = result.tiles.filter(t => t.suit === Suit.FLOWER).length;
    if (flowerCount > 0) {
      console.log(`Player ${i} dealt ${flowerCount} flowers.`);
    }
    players[i] = { ...players[i], hand: result.tiles };
    wall = result.wall;
  }

  const dealtState: GameState = {
    ...state,
    phase: GamePhase.PLAYING,
    currentPlayer: 0,
    wall,
    players,
    lastDiscard: null,
    lastDiscardPlayer: null,
    winner: null,
    turnAction: 'discard',
    wind: 'east',
  };

  return compensateFlowers(dealtState);
}

export function playerDrawTile(state: GameState, playerIndex: number): GameState {
  if (state.phase !== GamePhase.PLAYING) return state;
  if (state.currentPlayer !== playerIndex) return state;
  if (state.turnAction !== 'draw') return state;

  const result = drawTile(state.wall);
  if (result.tile === null) {
    return { ...state, phase: GamePhase.REVEAL };
  }

  const players = [...state.players];
  players[playerIndex] = addTileToHand(players[playerIndex], result.tile!);

  return {
    ...state,
    wall: result.wall,
    players,
    turnAction: 'discard',
    lastAction: 'draw',
  };
}

export function playerDiscardTile(state: GameState, playerIndex: number, tileId: string): GameState {
  if (state.phase !== GamePhase.PLAYING) return state;
  if (state.currentPlayer !== playerIndex) return state;
  if (state.turnAction !== 'discard') return state;

  const result = discardTile(state.players[playerIndex], tileId);
  if (result.tile === null) return state;

  const players = [...state.players];
  players[playerIndex] = result.player;

  // Set to waiting state - allow other players to claim chi/peng/gang/hu
  // Do NOT advance currentPlayer yet - wait for other players to act
  const isSamePlayerAsMeld = state.lastMeldAction && state.lastMeldAction.player === playerIndex;
  const newMeldAction = isSamePlayerAsMeld && state.lastMeldAction
    ? {
        type: state.lastMeldAction.type,
        player: state.lastMeldAction.player,
        tile: state.lastMeldAction.tile,
        discardedTile: result.tile,
      }
    : undefined;
  return {
    ...state,
    players,
    lastDiscard: result.tile,
    lastDiscardPlayer: playerIndex,
    turnAction: 'waiting',
    lastAction: 'discard',
    discardSequence: [...state.discardSequence, result.tile],
    lastMeldAction: newMeldAction,
  };
}

export function nextTurn(state: GameState): GameState {
  if (state.phase !== GamePhase.PLAYING) return state;
  if (state.turnAction !== 'draw') return state;

  const result = drawTile(state.wall);
  if (result.tile === null) {
    return { ...state, phase: GamePhase.REVEAL, winner: null, winType: null };
  }

  const players = [...state.players];
  players[state.currentPlayer] = addTileToHand(players[state.currentPlayer], result.tile!);

  return {
    ...state,
    wall: result.wall,
    players,
    turnAction: 'discard',
    lastAction: 'draw',
  };
}

export function aiDiscardTile(state: GameState, tile: Tile): GameState {
  if (state.phase !== GamePhase.PLAYING) return state;
  if (state.turnAction !== 'discard') return state;

  const result = discardTile(state.players[state.currentPlayer], tile.id);
  if (result.tile === null) return state;

  const players = [...state.players];
  players[state.currentPlayer] = result.player;

  const discarderIndex = state.currentPlayer;

  const isSamePlayerAsMeld = state.lastMeldAction && state.lastMeldAction.player === discarderIndex;
  const newMeldAction = isSamePlayerAsMeld && state.lastMeldAction
    ? {
        type: state.lastMeldAction.type,
        player: state.lastMeldAction.player,
        tile: state.lastMeldAction.tile,
        discardedTile: result.tile,
      }
    : undefined;
  return {
    ...state,
    players,
    lastDiscard: result.tile,
    lastDiscardPlayer: discarderIndex,
    turnAction: 'waiting',
    lastAction: 'discard',
    discardSequence: [...state.discardSequence, result.tile],
    lastMeldAction: newMeldAction,
  };
}

function canPlayerActOnDiscard(state: GameState, playerIndex: number): boolean {
  if (!state.lastDiscard || state.lastDiscardPlayer === null) return false;
  if (playerIndex === state.lastDiscardPlayer) return false;

  const player = state.players[playerIndex];
  const discard = state.lastDiscard;
  const discarderSeat = state.players[state.lastDiscardPlayer].id;
  const playerSeat = player.id;

  if (canChi(player, discard, discarderSeat, playerSeat)) return true;
  if (canPeng(player, discard)) return true;
  if (canWinByClaimingDiscard(player.hand, player.melds, discard)) return true;

  return false;
}

export function skipAction(state: GameState): GameState {
  const discarderIdx = state.lastDiscardPlayer ?? -1;
  const currentIdx = state.currentPlayer;
  let nextIdx = (currentIdx + 1) % 4;
  let skipped = 0;

  while (skipped < 3) {
    if (nextIdx === discarderIdx) {
      return {
        ...state,
        currentPlayer: (discarderIdx + 1) % 4,
        turnAction: 'draw',
      };
    }
    if (canPlayerActOnDiscard(state, nextIdx)) {
      return {
        ...state,
        currentPlayer: nextIdx,
      };
    }
    nextIdx = (nextIdx + 1) % 4;
    skipped++;
  }

  return {
    ...state,
    currentPlayer: (discarderIdx + 1) % 4,
    turnAction: 'draw',
  };
}

export function getCurrentPlayer(state: GameState): Player {
  return state.players[state.currentPlayer];
}

export function getPlayer(state: GameState, index: number): Player {
  return state.players[index];
}

export function getHumanPlayer(state: GameState): Player | undefined {
  return state.players.find((p) => p.isHuman);
}

export function isGameOver(state: GameState): boolean {
  return state.phase === GamePhase.GAME_OVER || state.phase === GamePhase.REVEAL || state.winner !== null;
}

export function getRemainingTiles(state: GameState): number {
  return getRemainingCount(state.wall);
}

export function checkWin(state: GameState, playerIndex: number): boolean {
  const player = state.players[playerIndex];
  const handSize = player.hand.length;

  // Standard win: 17 tiles (after drawing)
  // or 16 tiles when someone else discards
  return handSize === 17 || handSize === 16;
}

export function setWinner(
  state: GameState,
  winnerIndex: number,
  winType?: 'zimo' | 'dianpao' | 'flower'
): GameState {
  return {
    ...state,
    phase: GamePhase.REVEAL,
    winner: winnerIndex,
    winType: winType ?? null,
  };
}

/**
 * 流局 threshold (鐵八墩): the game draws to an end once this many
 * tiles or fewer remain in the wall.
 */
export const DRAW_LIMIT = 16;

/** Whether the game is drawn: remaining wall tiles are at the 流局 threshold. */
export function isDrawLimitReached(state: GameState): boolean {
  return getRemainingCount(state.wall) <= DRAW_LIMIT;
}

/**
 * Settle a REVEAL state into GAME_OVER: score the winner, award the
 * score, and record the breakdown. Pure — the store keeps only the
 * glue around it. Returns the state unchanged when it is not in the
 * REVEAL phase.
 */
export function settleReveal(state: GameState): GameState {
  if (state.phase !== GamePhase.REVEAL) return state;

  const players = [...state.players];
  let finalBreakdown: ScoreBreakdown | undefined;

  if (state.winner !== null) {
    const winner = players[state.winner];
    // The kong replacement tile is the only self-draw between a kong and
    // the player's discard, so a kong lastAction at a zimo win is 槓上開花.
    const isKongReplacementWin =
      state.lastAction === 'angang' || state.lastAction === 'gang';
    const specialType =
      state.winType === 'flower'
        ? 'flower'
        : state.winType === 'zimo'
          ? (isKongReplacementWin ? 'gangshanghua' : 'zimo')
          : undefined;
    // For a ron the claimed tile is still state.lastDiscard and never
    // entered the winner's hand, but it is part of the winning shape —
    // score the full claimed hand. Flower wins keep the hand as-is:
    // they score from the flower area and skip the shape gate.
    const scoringHand =
      state.winType === 'dianpao' && state.lastDiscard
        ? [...winner.hand, state.lastDiscard]
        : winner.hand;
    const scoreResult = calculateScoreBreakdown(
      scoringHand,
      winner.melds,
      specialType,
      winner.flowers.length,
    );
    finalBreakdown = scoreResult;

    players[state.winner] = {
      ...winner,
      score: winner.score + scoreResult.total,
    };
  }

  return {
    ...state,
    phase: GamePhase.GAME_OVER,
    winScoreBreakdown: finalBreakdown,
    players,
  };
}

/**
 * Remove tiles from player's hand by IDs
 */
function removeTilesFromHandByIds(player: Player, tileIds: string[]): Player {
  let hand = [...player.hand];
  for (const id of tileIds) {
    const idx = hand.findIndex(t => t.id === id);
    if (idx !== -1) {
      hand = [...hand.slice(0, idx), ...hand.slice(idx + 1)];
    }
  }
  return { ...player, hand };
}

/**
 * Player claims chi (eat) - forms a sequence meld
 * Removes tiles from hand, adds meld, discards the claimed tile from discard pile
 * Player must then discard a tile
 */
export function playerChi(
  state: GameState,
  playerIndex: number,
  handTileIds: string[],
  meldTiles: Tile[]
): GameState {
  if (state.phase !== GamePhase.PLAYING) return state;
  if (state.turnAction !== 'waiting') return state;
  if (!state.lastDiscard || state.lastDiscardPlayer === null) return state;
  if (playerIndex === state.lastDiscardPlayer) return state;

  const players = [...state.players];
  const player = players[playerIndex];

  // Remove tiles from hand
  const updatedPlayer = removeTilesFromHandByIds(player, handTileIds);

  // Add the meld
  const meld = {
    type: 'chi' as const,
    tiles: meldTiles,
    source: state.lastDiscard,
  };
  updatedPlayer.melds = [...updatedPlayer.melds, meld];
  players[playerIndex] = updatedPlayer;

  return {
    ...state,
    players,
    currentPlayer: playerIndex,
    turnAction: 'discard',
    lastAction: 'chi',
    lastDiscard: null,
    lastDiscardPlayer: null,
    discardSequence: state.discardSequence.slice(0, -1),
    lastMeldAction: {
      type: 'chi',
      player: playerIndex,
      tile: state.lastDiscard!,
    },
  };
}

/**
 * Player claims peng (pong) - forms a triplet meld
 * Removes tiles from hand, adds meld
 * Player must then discard a tile
 */
export function playerPeng(
  state: GameState,
  playerIndex: number,
  handTileIds: string[],
  meldTiles: Tile[]
): GameState {
  if (state.phase !== GamePhase.PLAYING) return state;
  if (state.turnAction !== 'waiting') return state;
  if (!state.lastDiscard || state.lastDiscardPlayer === null) return state;
  if (playerIndex === state.lastDiscardPlayer) return state;

  const players = [...state.players];
  const player = players[playerIndex];

  // Remove tiles from hand
  const updatedPlayer = removeTilesFromHandByIds(player, handTileIds);

  // Add the meld
  const meld = {
    type: 'peng' as const,
    tiles: meldTiles,
    source: state.lastDiscard,
  };
  updatedPlayer.melds = [...updatedPlayer.melds, meld];
  players[playerIndex] = updatedPlayer;

  return {
    ...state,
    players,
    currentPlayer: playerIndex,
    turnAction: 'discard',
    lastAction: 'peng',
    lastDiscard: null,
    lastDiscardPlayer: null,
    discardSequence: state.discardSequence.slice(0, -1),
    lastMeldAction: {
      type: 'peng',
      player: playerIndex,
      tile: state.lastDiscard!,
    },
  };
}

/**
 * Player claims gang (kong) - forms a quad meld from discard
 * Removes 3 tiles from hand, adds meld with discard
 * Player draws a replacement tile from the back of the wall
 * Player must then discard a tile
 */
export function playerGang(
  state: GameState,
  playerIndex: number,
  handTileIds: string[],
  meldTiles: Tile[]
): GameState {
  if (state.phase !== GamePhase.PLAYING) return state;
  if (state.turnAction !== 'waiting') return state;
  if (!state.lastDiscard || state.lastDiscardPlayer === null) return state;
  if (playerIndex === state.lastDiscardPlayer) return state;

  let wall = state.wall;
  const players = [...state.players];
  const player = players[playerIndex];

  // Remove tiles from hand
  let updatedPlayer = removeTilesFromHandByIds(player, handTileIds);

  // Add the meld
  const meld = {
    type: 'gang' as const,
    tiles: meldTiles,
    source: state.lastDiscard,
  };
  updatedPlayer.melds = [...updatedPlayer.melds, meld];

  // Draw a replacement tile from the wall (補槓)
  const drawResult = drawTile(wall);
  if (drawResult.tile) {
    updatedPlayer = addTileToHand(updatedPlayer, drawResult.tile);
    wall = drawResult.wall;
  }

  players[playerIndex] = updatedPlayer;

  const newState: GameState = {
    ...state,
    wall,
    players,
    currentPlayer: playerIndex,
    turnAction: 'discard',
    lastAction: 'gang',
    lastDiscard: null,
    lastDiscardPlayer: null,
    discardSequence: state.discardSequence.slice(0, -1),
    lastMeldAction: {
      type: 'gang',
      player: playerIndex,
      tile: state.lastDiscard!,
    },
  };

  // A flower as the kong replacement must be compensated like any other
  // draw, or it sits in the hand and the player can never win again.
  if (drawResult.tile?.suit === Suit.FLOWER) {
    return compensateFlowers(newState);
  }
  return newState;
}

/**
 * Perform a self-drawn kong (暗槓 or 補槓) during the discard phase:
 * move the konged tiles out of hand into a meld, draw one replacement
 * tile from the wall, and stay in the discard phase. Shared by the human
 * and AI paths so every kong draws its replacement. Returns the state
 * unchanged when the input is stale (wrong phase, or a 補槓 whose peng
 * meld is gone).
 */
export function performSelfDrawnKong(
  state: GameState,
  playerIndex: number,
  meldAction: MeldAction
): GameState {
  if (state.phase !== GamePhase.PLAYING) return state;
  if (state.turnAction !== 'discard') return state;

  const player = state.players[playerIndex];
  let updatedPlayer: Player;
  let lastAction: ActionType;

  if (meldAction.type === 'angang') {
    updatedPlayer = removeTilesFromHandByIds(
      player,
      meldAction.tiles.map((tile) => tile.id)
    );
    updatedPlayer = { ...updatedPlayer, melds: [...updatedPlayer.melds, meldAction.meld] };
    lastAction = 'angang';
  } else if (meldAction.type === 'gang' && meldAction.meld.source === 'self') {
    const oldPeng = player.melds.find(
      (meld) => meld.type === 'peng' && isSameTile(meld.tiles[0], meldAction.meld.tiles[0])
    );
    if (!oldPeng) return state;

    updatedPlayer = {
      ...player,
      // A valid 補槓 has exactly one copy of the kong tile in hand.
      hand: player.hand.filter((tile) => !isSameTile(tile, meldAction.tiles[0])),
      melds: [...player.melds.filter((meld) => meld !== oldPeng), meldAction.meld],
    };
    lastAction = 'gang';
  } else {
    return state;
  }

  let wall = state.wall;
  const drawResult = drawTile(wall);
  if (drawResult.tile) {
    updatedPlayer = addTileToHand(updatedPlayer, drawResult.tile);
    wall = drawResult.wall;
  }

  const players = [...state.players];
  players[playerIndex] = updatedPlayer;

  const newState: GameState = {
    ...state,
    wall,
    players,
    turnAction: 'discard',
    lastAction,
    lastMeldAction: {
      type: 'gang',
      player: playerIndex,
      // Name the kong tile, not the replacement tile drawn after it.
      tile: meldAction.tiles[0],
    },
  };

  // A flower as the kong replacement must be compensated like any other
  // draw, or it sits in the hand and the player can never win again.
  if (drawResult.tile?.suit === Suit.FLOWER) {
    return compensateFlowers(newState);
  }
  return newState;
}

/**
 * Whether a self-drawn tile is currently pending for the current player:
 * right after their own draw, or right after a kong's replacement draw.
 * A zimo may only be declared while this holds — after claiming chi/peng
 * the completing tile came from a discard (a ron, or nothing), never a
 * self-draw, so declaring zimo there would award the 自摸 tai wrongly.
 */
export function hasPendingSelfDrawnTile(state: GameState): boolean {
  return state.lastAction === 'draw' || state.lastAction === 'angang' || state.lastAction === 'gang';
}
