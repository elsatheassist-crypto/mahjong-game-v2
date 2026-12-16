import {
  GamePhase,
  GameState,
  aiDiscardTile,
  checkFlowerWin,
  compensateFlowers,
  getCurrentPlayer,
  hasPendingSelfDrawnTile,
  isDrawLimitReached,
  nextTurn,
  performSelfDrawnKong,
  playerChi,
  playerGang,
  playerPeng,
  setWinner,
  skipAction,
} from '../core/game';
import { GameLogEvent } from '../core/gameLog';
import { formatTileCode } from '../core/tileNotation';
import { Tile } from '../core/tile';
import { MeldAction, getAvailableActions, getSelfDrawnActions } from '../core/meld';
import { canWinByClaimingDiscard, checkWin } from '../core/win';
import { getRemainingCount } from '../core/wall';
import { AIAgent } from '../ai/base';

/**
 * The single owner of the automatic turn flow. Reproduces the
 * algorithm-mode behavior of the old gameStore.executeAITurn exactly,
 * with no zustand, timers, DOM or LLM — so simulations and the real
 * game run the same engine and reproduced bugs stay fixed.
 */

export interface AutoTurnResult {
  state: GameState;
  events: GameLogEvent[];
  /** Delay before the next automatic turn, or null to stop the loop. */
  nextDelayMs: number | null;
}

const DRAW_DELAY_MS = 800;
const MELD_DELAY_MS = 500;
const PASS_DELAY_MS = 300;

export async function stepAutoTurn(state: GameState, agent: AIAgent): Promise<AutoTurnResult> {
  if (state.phase !== GamePhase.PLAYING) {
    return { state, events: [], nextDelayMs: null };
  }

  switch (state.turnAction) {
    case 'draw':
      return stepDraw(state, agent);
    case 'discard':
      return stepDiscard(state, agent);
    case 'waiting':
      return stepWaiting(state, agent);
    default:
      return { state, events: [], nextDelayMs: null };
  }
}

function buildWinEvent(
  winner: number,
  winType: 'zimo' | 'dianpao' | 'flower',
  discarder?: number
): GameLogEvent {
  return discarder === undefined
    ? { type: 'win', player: winner, winType }
    : { type: 'win', player: winner, winType, discarder };
}

/** Newly gained flower tiles per player between two states. */
function flowerEvents(before: GameState, after: GameState): GameLogEvent[] {
  const events: GameLogEvent[] = [];
  for (let i = 0; i < after.players.length; i++) {
    const beforeCodes = new Set(before.players[i].flowers.map(formatTileCode));
    const gained = after.players[i].flowers.filter(t => !beforeCodes.has(formatTileCode(t)));
    if (gained.length > 0) {
      events.push({ type: 'flower', player: i, tiles: gained.map(formatTileCode) });
    }
  }
  return events;
}

/**
 * The tile a kong drew as its replacement: the added hand tile, or the
 * flower that went straight to the player's flower area.
 */
function findReplacementTile(before: GameState, after: GameState, playerIndex: number): Tile | null {
  const beforePlayer = before.players[playerIndex];
  const afterPlayer = after.players[playerIndex];

  const beforeFlowerIds = new Set(beforePlayer.flowers.map(t => t.id));
  const gainedFlowers = afterPlayer.flowers.filter(t => !beforeFlowerIds.has(t.id));
  if (gainedFlowers.length > 0) return gainedFlowers[0];

  const beforeHandIds = new Set(beforePlayer.hand.map(t => t.id));
  const added = afterPlayer.hand.filter(t => !beforeHandIds.has(t.id));
  return added.length > 0 ? added[added.length - 1] : null;
}

async function stepDraw(state: GameState, agent: AIAgent): Promise<AutoTurnResult> {
  // 流局（鐵八墩）：remaining tiles at the threshold end the game.
  if (isDrawLimitReached(state)) {
    const drawn = { ...state, phase: GamePhase.REVEAL, winner: null, winType: null };
    return {
      state: drawn,
      events: [{ type: 'draw-game', reason: 'eight-piles', wallRemaining: getRemainingCount(state.wall) }],
      nextDelayMs: null,
    };
  }

  let newState = nextTurn(state);
  if (newState.phase !== GamePhase.PLAYING) {
    return {
      state: newState,
      events: [{ type: 'draw-game', reason: 'wall-empty', wallRemaining: getRemainingCount(newState.wall) }],
      nextDelayMs: null,
    };
  }

  const events: GameLogEvent[] = [];

  // The tile nextTurn actually drew: the wall front tile it consumed.
  // The log records this tile even when flower compensation replaces it.
  const drawnTileForLog = newState.wall.tiles[newState.wall.position - 1];
  if (drawnTileForLog) {
    events.push({
      type: 'draw',
      player: newState.currentPlayer,
      tile: formatTileCode(drawnTileForLog),
      wallRemaining: getRemainingCount(newState.wall),
      source: 'wall',
    });
  }

  const beforeCompensation = newState;
  newState = compensateFlowers(newState);
  events.push(...flowerEvents(beforeCompensation, newState));

  // The old store read the drawn tile after flower compensation: a drawn
  // flower moved to the flower area and its replacement is the tile in
  // hand, so melds are offered on that replacement (暗槓/補槓).
  const drawnTileForAction = newState.wall.tiles[newState.wall.position - 1];

  const flowerWinResult = checkFlowerWin(newState);
  if (flowerWinResult.winner !== null) {
    const winState = setWinner(newState, flowerWinResult.winner, 'flower');
    events.push(buildWinEvent(flowerWinResult.winner, 'flower', flowerWinResult.discarder ?? undefined));
    return { state: winState, events, nextDelayMs: null };
  }

  const aiPlayer = getCurrentPlayer(newState);

  // 自摸 before any meld option, as in the old store.
  const winResult = checkWin(aiPlayer.hand, aiPlayer.melds);
  if (winResult.isWin) {
    const winState = setWinner(newState, newState.currentPlayer, 'zimo');
    events.push(buildWinEvent(newState.currentPlayer, 'zimo'));
    return { state: winState, events, nextDelayMs: null };
  }

  const selfDrawnActions = drawnTileForAction
    ? getSelfDrawnActions(aiPlayer, drawnTileForAction)
    : [];
  if (selfDrawnActions.length > 0) {
    const decision = await agent.decideSelfDrawn(aiPlayer, selfDrawnActions, newState);
    if (decision.action === 'meld' && decision.meldAction) {
      const meldAction = decision.meldAction;

      if (meldAction.type === 'hu') {
        const winState = setWinner(newState, newState.currentPlayer, 'zimo');
        events.push(buildWinEvent(newState.currentPlayer, 'zimo'));
        return { state: winState, events, nextDelayMs: null };
      }

      if (meldAction.type === 'angang' || (meldAction.type === 'gang' && meldAction.meld.source === 'self')) {
        const meldState = performSelfDrawnKong(newState, newState.currentPlayer, meldAction);

        if (meldState !== newState) {
          events.push({
            type: 'meld',
            player: newState.currentPlayer,
            meldType: meldAction.type,
            tiles: meldAction.meld.tiles.map(formatTileCode),
          });

          const replacement = findReplacementTile(newState, meldState, newState.currentPlayer);
          if (replacement) {
            events.push({
              type: 'draw',
              player: newState.currentPlayer,
              tile: formatTileCode(replacement),
              wallRemaining: getRemainingCount(meldState.wall),
              source: 'kong-replacement',
            });
          }
          events.push(...flowerEvents(newState, meldState));

          // The replacement is a draw like any other: it may complete a
          // flower win or a 槓上開花.
          const meldFlowerWin = checkFlowerWin(meldState);
          if (meldFlowerWin.winner !== null) {
            const winState = setWinner(meldState, meldFlowerWin.winner, 'flower');
            events.push(buildWinEvent(meldFlowerWin.winner, 'flower', meldFlowerWin.discarder ?? undefined));
            return { state: winState, events, nextDelayMs: null };
          }

          const postKongPlayer = meldState.players[meldState.currentPlayer];
          const kongWinResult = checkWin(postKongPlayer.hand, postKongPlayer.melds);
          if (kongWinResult.isWin) {
            const winState = setWinner(meldState, meldState.currentPlayer, 'zimo');
            events.push(buildWinEvent(meldState.currentPlayer, 'zimo'));
            return { state: winState, events, nextDelayMs: null };
          }

          return { state: meldState, events, nextDelayMs: DRAW_DELAY_MS };
        }
      }
    }
  }

  // No self-drawn actions, or the agent passed: continue to discard.
  return { state: newState, events, nextDelayMs: DRAW_DELAY_MS };
}

function discardEvents(state: GameState, newState: GameState): GameLogEvent[] {
  if (newState === state || !newState.lastDiscard) return [];
  return [
    {
      type: 'discard',
      player: state.currentPlayer,
      tile: formatTileCode(newState.lastDiscard),
    },
  ];
}

async function stepDiscard(state: GameState, agent: AIAgent): Promise<AutoTurnResult> {
  const aiPlayer = getCurrentPlayer(state);

  try {
    const thinkTime = agent.getThinkTime();
    const tileToDiscard = await agent.decideDiscard(aiPlayer, state);
    if (!tileToDiscard) {
      return { state, events: [], nextDelayMs: null };
    }
    const newState = aiDiscardTile(state, tileToDiscard);
    return { state: newState, events: discardEvents(state, newState), nextDelayMs: thinkTime };
  } catch {
    // Same fallback as the old store's fallbackAIDiscard: discard the
    // first tile and never surface the AI error to the caller.
    const firstTile = aiPlayer.hand[0];
    if (!firstTile) {
      return { state, events: [], nextDelayMs: null };
    }
    const newState = aiDiscardTile(state, firstTile);
    return { state: newState, events: discardEvents(state, newState), nextDelayMs: null };
  }
}

async function stepWaiting(state: GameState, agent: AIAgent): Promise<AutoTurnResult> {
  const aiPlayer = getCurrentPlayer(state);
  // A player can never claim their own discard: treat it as no
  // available actions so the empty path below advances the turn
  // without ever evaluating the discarder's own tile.
  const isOwnDiscard = state.currentPlayer === state.lastDiscardPlayer;
  const canWin = isOwnDiscard
    ? false
    : canWinByClaimingDiscard(aiPlayer.hand, aiPlayer.melds, state.lastDiscard!);
  const availableActions = isOwnDiscard
    ? []
    : getAvailableActions(
        aiPlayer,
        state.lastDiscard!,
        state.players[state.lastDiscardPlayer!].id,
        aiPlayer.id,
        canWin
      );

  if (availableActions.length === 0) {
    // Own-discard auto-skip or nothing to claim: no pass event.
    return { state: skipAction(state), events: [], nextDelayMs: PASS_DELAY_MS };
  }

  const decision = await agent.decideMeld(aiPlayer, availableActions, state);
  if (decision.action !== 'meld' || !decision.meldAction) {
    // A real decision was made and declined.
    return {
      state: skipAction(state),
      events: [{ type: 'pass', player: state.currentPlayer }],
      nextDelayMs: PASS_DELAY_MS,
    };
  }

  const meldAction = decision.meldAction;

  if (meldAction.type === 'hu') {
    const winState = setWinner(state, state.currentPlayer, 'dianpao');
    return {
      state: winState,
      events: [buildWinEvent(state.currentPlayer, 'dianpao', state.lastDiscardPlayer ?? undefined)],
      nextDelayMs: null,
    };
  }

  let newState: GameState;
  const handTileIds = meldAction.tiles.map(t => t.id);

  if (meldAction.type === 'peng') {
    newState = playerPeng(state, state.currentPlayer, handTileIds, meldAction.meld.tiles);
  } else if (meldAction.type === 'gang') {
    newState = playerGang(state, state.currentPlayer, handTileIds, meldAction.meld.tiles);
  } else if (meldAction.type === 'chi') {
    newState = playerChi(state, state.currentPlayer, handTileIds, meldAction.meld.tiles);
  } else {
    // Unknown action type: walk the turn like a declined decision.
    return {
      state: skipAction(state),
      events: [{ type: 'pass', player: state.currentPlayer }],
      nextDelayMs: PASS_DELAY_MS,
    };
  }

  if (newState === state) {
    // The engine refused the claim (stale/impossible): walk the turn.
    return {
      state: newState,
      events: [{ type: 'pass', player: state.currentPlayer }],
      nextDelayMs: PASS_DELAY_MS,
    };
  }

  const events: GameLogEvent[] = [
    {
      type: 'meld',
      player: state.currentPlayer,
      meldType: meldAction.type,
      tiles: meldAction.meld.tiles.map(formatTileCode),
      from: state.lastDiscardPlayer ?? undefined,
    },
  ];

  if (meldAction.type === 'gang') {
    const replacement = findReplacementTile(state, newState, state.currentPlayer);
    if (replacement) {
      events.push({
        type: 'draw',
        player: state.currentPlayer,
        tile: formatTileCode(replacement),
        wallRemaining: getRemainingCount(newState.wall),
        source: 'kong-replacement',
      });
    }
    events.push(...flowerEvents(state, newState));

    // The kong replacement is a draw like any other and may complete a
    // flower win.
    const flowerWinResult = checkFlowerWin(newState);
    if (flowerWinResult.winner !== null) {
      const winState = setWinner(newState, flowerWinResult.winner, 'flower');
      events.push(buildWinEvent(flowerWinResult.winner, 'flower', flowerWinResult.discarder ?? undefined));
      return { state: winState, events, nextDelayMs: null };
    }
  }

  // Win check after forming a meld from a discard. Only a kong leaves a
  // pending self-drawn tile (its replacement draw), so only a kong can
  // produce a legitimate 槓上開花 here (issue #31).
  if (hasPendingSelfDrawnTile(newState)) {
    const afterMeldPlayer = newState.players[newState.currentPlayer];
    const winResult = checkWin(afterMeldPlayer.hand, afterMeldPlayer.melds);
    if (winResult.isWin) {
      const winState = setWinner(newState, newState.currentPlayer, 'zimo');
      events.push(buildWinEvent(newState.currentPlayer, 'zimo'));
      return { state: winState, events, nextDelayMs: null };
    }
  }

  return { state: newState, events, nextDelayMs: MELD_DELAY_MS };
}
