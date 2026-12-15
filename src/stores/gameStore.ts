import { create } from 'zustand';
import {
  GameState,
  GamePhase,
  createInitialState,
  startGame as startGameCore,
  playerDrawTile as playerDrawTileCore,
  playerDiscardTile as playerDiscardTileCore,
  nextTurn,
  aiDiscardTile,
  skipAction,
  setWinner,
  getCurrentPlayer,
  playerChi,
  playerPeng,
  playerGang,
  performSelfDrawnKong,
  compensateFlowers,
  checkFlowerWin,
  getRemainingTiles,
  hasPendingSelfDrawnTile,
} from '../core/game';
import { drawTile } from '../core/wall';
import { createAI } from '../ai';
import { createLLMAgent } from '../ai/llm/agent';
import { AIDecision } from '../ai/base';
import { calculateShanten } from '../ai/helpers';
import { canWinByClaimingDiscard, checkWin } from '../core/win';
import { Tile, Suit, isSameTile } from '../core/tile';
import { getChiOptions, getPengOption, getGangOption, getAvailableActions, getSelfDrawnActions, canAngang, MeldAction } from '../core/meld';
import { calculateScoreBreakdown } from '../core/score';

let humanAssistAutoPlayTimeout: ReturnType<typeof setTimeout> | null = null;

const RESET_ASSIST_TRANSIENT_STATE: Pick<GameStore, 'currentHint' | 'isHintLoading' | 'hintTurnId'> = {
  currentHint: null,
  isHintLoading: false,
  hintTurnId: '',
};

export type AIDifficulty = 'easy' | 'normal' | 'hard';
export type AIMode = 'algorithm' | 'llm' | 'hybrid';
export type TileSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'auto';
export type AssistMode = 'none' | 'hint' | 'auto';
export type HumanAiMode = 'algorithm' | 'llm';
export type HumanAssistHint = { action: string; tile?: Tile; meldAction?: MeldAction; reason?: string } | null;

interface LLMConfigData {
  provider: 'minimax' | 'openrouter' | 'gemini';
  apiKey: string;
  model: string;
}

export type HybridConfig = {
  discard: 'algorithm' | 'llm';
  meld: 'algorithm' | 'llm';
  hu: 'algorithm' | 'llm';
};

interface GameStore {
  state: GameState;
  difficulty: AIDifficulty;
  aiMode: AIMode;
  assistMode: AssistMode;
  humanAiMode: HumanAiMode;
  autoPlayDelay: number;
  soundEnabled: boolean;
  tileSize: TileSize;
  isAITurn: boolean;
  selectedTileId: string | null;
  lastDrawnTileId: string | null;
  llmConfig: LLMConfigData | null;
  hybridConfig: HybridConfig;
  isLLMThinking: boolean;
  chiOptionSelect: MeldAction[];
  currentHint: HumanAssistHint;
  isHintLoading: boolean;
  hintTurnId: string;

  startNewGame: () => void;
  setDifficulty: (d: AIDifficulty) => void;
  setAIMode: (m: AIMode) => void;
  setAssistMode: (m: AssistMode) => void;
  setHumanAiMode: (m: HumanAiMode) => void;
  setAutoPlayDelay: (delay: number) => void;
  setSoundEnabled: (e: boolean) => void;
  setTileSize: (s: TileSize) => void;
  setLLMConfig: (c: LLMConfigData | null) => void;
  setHybridConfig: (c: Partial<HybridConfig>) => void;

  selectTile: (tileId: string | null) => void;
  drawTile: () => void;
  discardTile: (tileId: string) => void;
  passAction: () => void;
  chiAction: () => void;
  chiActionWithOption: (option: MeldAction) => void;
  pengAction: () => void;
  gangAction: () => void;
  gangActionWithOption: (meldAction: MeldAction) => void;
  winAction: () => void;
  confirmReveal: () => void;
  executeAITurn: () => Promise<void>;
  cancelAutoPlay: () => void;
  startAITurnIfNeeded: () => void;
  startHumanAssistIfNeeded: () => void;
}

const STORAGE_KEY = 'mahjong-llm-config';

function loadLLMConfig(): LLMConfigData | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const config = JSON.parse(stored);
      if (config.provider && config.apiKey && config.model) {
        return config;
      }
    }
  } catch {
    // Ignore invalid localStorage data.
  }
  return null;
}

function saveLLMConfig(config: LLMConfigData | null): void {
  try {
    if (config) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore localStorage write failures.
  }
}

const HYBRID_STORAGE_KEY = 'mahjong-hybrid-config';
const DEFAULT_HYBRID_CONFIG: HybridConfig = {
  discard: 'algorithm',
  meld: 'algorithm',
  hu: 'algorithm',
};

function loadHybridConfig(): HybridConfig {
  try {
    const stored = localStorage.getItem(HYBRID_STORAGE_KEY);
    if (stored) {
      const config = JSON.parse(stored);
      if (
        config &&
        typeof config.discard === 'string' &&
        typeof config.meld === 'string' &&
        typeof config.hu === 'string'
      ) {
        return {
          discard: config.discard === 'llm' ? 'llm' : 'algorithm',
          meld: config.meld === 'llm' ? 'llm' : 'algorithm',
          hu: config.hu === 'llm' ? 'llm' : 'algorithm',
        };
      }
    }
  } catch {
    // Ignore invalid localStorage data.
  }
  return DEFAULT_HYBRID_CONFIG;
}

function saveHybridConfig(config: HybridConfig): void {
  try {
    localStorage.setItem(HYBRID_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore localStorage write failures.
  }
}

const TILE_SIZE_STORAGE_KEY = 'mahjong-tile-size';
const DEFAULT_TILE_SIZE: TileSize = 'auto';

function loadTileSize(): TileSize {
  try {
    const stored = localStorage.getItem(TILE_SIZE_STORAGE_KEY);
    if (stored) {
      const size = stored as TileSize;
      if (['xs', 'sm', 'md', 'lg', 'xl', 'auto'].includes(size)) {
        return size;
      }
    }
  } catch {
    // Ignore invalid localStorage data.
  }
  return DEFAULT_TILE_SIZE;
}

function saveTileSize(size: TileSize): void {
  try {
    localStorage.setItem(TILE_SIZE_STORAGE_KEY, size);
  } catch {
    // Ignore localStorage write failures.
  }
}

function clearHumanAssistAutoPlayTimeout(): void {
  if (humanAssistAutoPlayTimeout) {
    clearTimeout(humanAssistAutoPlayTimeout);
    humanAssistAutoPlayTimeout = null;
  }
}

function clearPendingAssist(set: (state: Partial<GameStore>) => void): void {
  clearHumanAssistAutoPlayTimeout();
  set(RESET_ASSIST_TRANSIENT_STATE);
}

function isHumanAssistableTurn(state: GameState): boolean {
  return (
    state.phase === GamePhase.PLAYING &&
    state.currentPlayer === 0 &&
    (state.turnAction === 'discard' || state.turnAction === 'waiting' || state.turnAction === 'draw')
  );
}

function syncHumanAssistAfterTransition(
  set: (state: Partial<GameStore>) => void,
  get: () => GameStore,
  state: GameState
): void {
  clearPendingAssist(set);

  if (!isHumanAssistableTurn(state)) {
    return;
  }

  setTimeout(() => get().startHumanAssistIfNeeded(), 0);
}

function getCurrentSelfDrawnTile(state: GameStore): Tile | null {
  if (!state.lastDrawnTileId) {
    return null;
  }

  return state.state.players[0].hand.find((tile) => tile.id === state.lastDrawnTileId) ?? null;
}

/**
 * Self-drawn kong options available to the human player in the discard phase:
 * 暗槓 (4 identical tiles in hand) and 補槓 (already ponged + drew the 4th tile).
 * When no drawn tile is tracked (e.g. right after claiming chi/peng), a
 * concealed kong already in hand is still available.
 */
function getHumanSelfDrawnKongOptions(store: GameStore): MeldAction[] {
  const humanPlayer = store.state.players[0];
  const drawnTile = getCurrentSelfDrawnTile(store);

  if (drawnTile) {
    return getSelfDrawnActions(humanPlayer, drawnTile);
  }

  return canAngang(humanPlayer);
}

function executeHumanSelfDrawnKong(
  set: (state: Partial<GameStore>) => void,
  get: () => GameStore,
  state: GameState,
  meldAction: MeldAction
): void {
  let newState = performSelfDrawnKong(state, 0, meldAction);
  if (newState === state) return;

  // 檢查花牌胡牌（七搶一或八仙過海）— the kong replacement is a draw
  // like any other and may complete the flower win.
  const flowerWinResult = checkFlowerWin(newState);
  if (flowerWinResult.winner !== null) {
    newState = setWinner(newState, flowerWinResult.winner, 'flower');
    clearPendingAssist(set);
  }

  // The replacement tile is the only hand tile the kong added.
  const previousIds = new Set(state.players[0].hand.map((tile) => tile.id));
  const replacementTile = newState.players[0].hand.find((tile) => !previousIds.has(tile.id));

  set({
    state: newState,
    selectedTileId: null,
    lastDrawnTileId: replacementTile ? replacementTile.id : null,
  });
  syncHumanAssistAfterTransition(set, get, newState);
}

export const useGameStore = create<GameStore>((set, get) => ({
  state: createInitialState(),
  difficulty: 'hard',
  aiMode: 'algorithm',
  assistMode: 'none',
  humanAiMode: 'algorithm',
  autoPlayDelay: 1500,
  soundEnabled: true,
  tileSize: loadTileSize(),
  isAITurn: false,
  selectedTileId: null,
  lastDrawnTileId: null,
  llmConfig: loadLLMConfig(),
  hybridConfig: loadHybridConfig(),
  isLLMThinking: false,
  chiOptionSelect: [],
  currentHint: null,
  isHintLoading: false,
  hintTurnId: '',

  startNewGame: () => {
    let newState = startGameCore(createInitialState());

    // 檢查是否有花牌胡牌（七搶一或八仙過海）
    const flowerWinResult = checkFlowerWin(newState);
    if (flowerWinResult.winner !== null) {
      newState = setWinner(newState, flowerWinResult.winner, 'flower');
    }

    clearPendingAssist(set);

    set({
      state: newState,
      selectedTileId: null,
      lastDrawnTileId: null,
      isAITurn: false,
      isLLMThinking: false,
      chiOptionSelect: [],
    });

    if (newState.currentPlayer !== 0 && newState.phase !== GamePhase.REVEAL) {
      setTimeout(() => get().startAITurnIfNeeded(), 500);
    } else {
      syncHumanAssistAfterTransition(set, get, newState);
    }
  },

  setDifficulty: (difficulty) => set({ difficulty }),
  setAIMode: (aiMode) => set({ aiMode }),
  setAssistMode: (assistMode) => {
    clearPendingAssist(set);
    set({ assistMode });

    if (assistMode !== 'none' && isHumanAssistableTurn(get().state)) {
      setTimeout(() => get().startHumanAssistIfNeeded(), 0);
    }
  },
  setHumanAiMode: (humanAiMode) => set({ humanAiMode }),
  setAutoPlayDelay: (autoPlayDelay) => set({ autoPlayDelay }),
  setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
  setTileSize: (tileSize) => {
    saveTileSize(tileSize);
    set({ tileSize });
  },
  setLLMConfig: (llmConfig) => {
    saveLLMConfig(llmConfig);
    set({ llmConfig });
  },
  setHybridConfig: (partialConfig) => {
    const currentConfig = get().hybridConfig;
    const newConfig: HybridConfig = {
      discard: partialConfig.discard ?? currentConfig.discard,
      meld: partialConfig.meld ?? currentConfig.meld,
      hu: partialConfig.hu ?? currentConfig.hu,
    };
    saveHybridConfig(newConfig);
    set({ hybridConfig: newConfig });
  },

  selectTile: (tileId) => set({ selectedTileId: tileId }),

  drawTile: () => {
    const { state } = get();
    if (state.phase !== GamePhase.PLAYING) return;
    if (state.currentPlayer !== 0) return;
    if (state.turnAction !== 'draw') return;

    // 檢查流局條件（鐵八墩規則：剩餘牌數 <= 16 張時流局）
    if (getRemainingTiles(state) <= 16) {
      clearPendingAssist(set);
      set({
        state: {
          ...state,
          phase: GamePhase.REVEAL,
          winner: null,
          winType: null,
        },
      });
      return;
    }

    const drawnResult = drawTile(state.wall);
    if (drawnResult.tile === null) {
      clearPendingAssist(set);
      set({
        state: {
          ...state,
          phase: GamePhase.REVEAL,
          winner: null,
          winType: null,
        },
      });
      return;
    }

    const drawnTile = drawnResult.tile;
    const newWall = drawnResult.wall;

    const players = [...state.players];
    players[0] = { ...players[0], hand: [...players[0].hand, drawnTile] };

    let newState: GameState = {
      ...state,
      wall: newWall,
      players,
      turnAction: 'discard',
      lastAction: 'draw',
    };

    // 摸牌後檢查並補花
    newState = compensateFlowers(newState);

    // 檢查花牌胡牌（七搶一或八仙過海）
    const flowerWinResult = checkFlowerWin(newState);
    if (flowerWinResult.winner !== null) {
      newState = setWinner(newState, flowerWinResult.winner, 'flower');
      clearPendingAssist(set);
    }

    set({ state: newState, selectedTileId: null, lastDrawnTileId: drawnTile.id });
    syncHumanAssistAfterTransition(set, get, newState);
  },

  discardTile: (tileId) => {
    clearPendingAssist(set);

    const { state } = get();
    if (state.phase !== GamePhase.PLAYING) return;
    if (state.currentPlayer !== 0) return;
    if (state.turnAction !== 'discard') return;

    const result = playerDiscardTileCore(state, 0, tileId);
    if (result.lastDiscard) {
      set({ state: result, selectedTileId: null, lastDrawnTileId: null });
      setTimeout(() => get().passAction(), 100);
    }
  },

  passAction: () => {
    const { state } = get();
    // 過 only declines a pending claim. Outside the waiting phase there
    // is nothing to pass and skipAction would walk the turn on a stale
    // discard.
    if (state.turnAction !== 'waiting') return;

    clearPendingAssist(set);
    const newState = skipAction(state);

    // 檢查是否需要進入流局（鐵八墩規則：剩餘牌數 <= 16 張時流局）
    if (newState.phase === GamePhase.PLAYING && newState.turnAction === 'draw') {
      if (getRemainingTiles(newState) <= 16) {
        set({
          state: {
            ...newState,
            phase: GamePhase.REVEAL,
            winner: null,
            winType: null,
          },
          chiOptionSelect: [],
        });
        return;
      }
    }

    set({ state: newState, chiOptionSelect: [] });

    if (newState.phase === GamePhase.PLAYING && newState.currentPlayer !== 0) {
      setTimeout(() => get().startAITurnIfNeeded(), 300);
    } else {
      syncHumanAssistAfterTransition(set, get, newState);
    }
  },

  chiAction: () => {
    clearPendingAssist(set);

    const { state } = get();
    if (state.phase !== GamePhase.PLAYING) return;
    if (state.turnAction !== 'waiting') return;
    if (!state.lastDiscard || state.lastDiscardPlayer === null) return;

    const humanPlayer = state.players[0];
    const chiOptions = getChiOptions(humanPlayer, state.lastDiscard);

    if (chiOptions.length === 0) return;

    if (chiOptions.length > 1) {
      set({ chiOptionSelect: chiOptions });
      return;
    }

    const chiOption = chiOptions[0];
    const handTileIds = chiOption.tiles.map(t => t.id);
    const newState = playerChi(state, 0, handTileIds, chiOption.meld.tiles);

    set({ state: newState, selectedTileId: null, lastDrawnTileId: null, chiOptionSelect: [] });
    syncHumanAssistAfterTransition(set, get, newState);
  },

  chiActionWithOption: (chiOption: MeldAction) => {
    clearPendingAssist(set);

    const { state } = get();
    if (state.phase !== GamePhase.PLAYING) return;
    if (state.turnAction !== 'waiting') return;
    if (!state.lastDiscard || state.lastDiscardPlayer === null) return;

    const handTileIds = chiOption.tiles.map(t => t.id);
    const newState = playerChi(state, 0, handTileIds, chiOption.meld.tiles);

    set({ state: newState, selectedTileId: null, lastDrawnTileId: null, chiOptionSelect: [] });
    syncHumanAssistAfterTransition(set, get, newState);
  },

  pengAction: () => {
    clearPendingAssist(set);

    const { state } = get();
    if (state.phase !== GamePhase.PLAYING) return;
    if (state.turnAction !== 'waiting') return;
    if (!state.lastDiscard || state.lastDiscardPlayer === null) return;

    const humanPlayer = state.players[0];
    const pengOption = getPengOption(humanPlayer, state.lastDiscard);

    if (!pengOption) return;

    const handTileIds = pengOption.tiles.map(t => t.id);
    const newState = playerPeng(state, 0, handTileIds, pengOption.meld.tiles);

    set({ state: newState, selectedTileId: null, lastDrawnTileId: null, chiOptionSelect: [] });
    syncHumanAssistAfterTransition(set, get, newState);
  },

  gangAction: () => {
    clearPendingAssist(set);

    const { state } = get();
    if (state.phase !== GamePhase.PLAYING) return;

    // 出牌階段：自摸槓（暗槓／補槓）。只有唯一選項時直接執行；
    // 有多個選項時由 UI 讓玩家選擇，再走 gangActionWithOption。
    if (state.turnAction === 'discard') {
      if (state.currentPlayer !== 0) return;
      const selfDrawnActions = getHumanSelfDrawnKongOptions(get());
      if (selfDrawnActions.length !== 1) return;
      executeHumanSelfDrawnKong(set, get, state, selfDrawnActions[0]);
      return;
    }

    if (state.turnAction !== 'waiting') return;
    if (!state.lastDiscard || state.lastDiscardPlayer === null) return;

    const humanPlayer = state.players[0];
    const gangOption = getGangOption(humanPlayer, state.lastDiscard);

    if (!gangOption) return;

    const handTileIds = gangOption.tiles.map((t: Tile) => t.id);
    let newState = playerGang(state, 0, handTileIds, gangOption.meld.tiles);

    // 檢查花牌胡牌（七搶一或八仙過海）— the kong replacement is a draw
    // like any other and may complete the flower win.
    const flowerWinResult = checkFlowerWin(newState);
    if (flowerWinResult.winner !== null) {
      newState = setWinner(newState, flowerWinResult.winner, 'flower');
      clearPendingAssist(set);
    }

    set({ state: newState, selectedTileId: null, lastDrawnTileId: null, chiOptionSelect: [] });
    syncHumanAssistAfterTransition(set, get, newState);
  },

  gangActionWithOption: (meldAction: MeldAction) => {
    clearPendingAssist(set);

    const { state } = get();
    if (state.phase !== GamePhase.PLAYING) return;
    if (state.turnAction !== 'discard') return;
    if (state.currentPlayer !== 0) return;

    // 只執行當下確實可用的自摸槓選項，避免用過期選項改到手牌。
    const selfDrawnActions = getHumanSelfDrawnKongOptions(get());
    const selected = selfDrawnActions.find(
      (action) =>
        action.type === meldAction.type &&
        action.tiles[0] &&
        meldAction.tiles[0] &&
        isSameTile(action.tiles[0], meldAction.tiles[0])
    );
    if (!selected) return;

    executeHumanSelfDrawnKong(set, get, state, selected);
  },

  winAction: () => {
    clearPendingAssist(set);

    const { state } = get();
    if (state.phase !== GamePhase.PLAYING) return;

    if (state.turnAction === 'discard') {
      // A zimo needs a pending self-drawn tile (own draw or kong
      // replacement). After claiming chi/peng the hand may be complete,
      // but the completing tile came from a discard — no win here
      // (issue #31); the player simply discards.
      if (!hasPendingSelfDrawnTile(state)) return;
      if (!checkWin(state.players[0].hand, state.players[0].melds).isWin) return;
      const newState = setWinner(state, 0, 'zimo');
      set({ state: newState, selectedTileId: null });
      return;
    }

    // A ron happens only in the waiting phase, off another player's
    // discard, and only when that discard completes the hand.
    if (state.turnAction !== 'waiting') return;
    if (!state.lastDiscard || state.lastDiscardPlayer === 0) return;
    if (!canWinByClaimingDiscard(state.players[0].hand, state.players[0].melds, state.lastDiscard)) {
      return;
    }

    const newState = setWinner(state, 0, 'dianpao');
    set({ state: newState, selectedTileId: null });
  },

  confirmReveal: () => {
    const { state } = get();
    if (state.phase !== GamePhase.REVEAL) return;

    const players = [...state.players];
    let finalBreakdown = undefined;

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

    const newState: GameState = {
      ...state,
      phase: GamePhase.GAME_OVER,
      winScoreBreakdown: finalBreakdown,
      players,
    };

    clearPendingAssist(set);
    set({ state: newState, lastDrawnTileId: null });
  },

  cancelAutoPlay: () => {
    clearPendingAssist(set);
    set({ assistMode: 'none' });
  },

  startAITurnIfNeeded: () => {
    const { state } = get();
    if (state.phase !== GamePhase.PLAYING) return;
    if (state.currentPlayer === 0) return;

    set({ isAITurn: true });
    get().executeAITurn();
  },

  startHumanAssistIfNeeded: () => {
    const { state, assistMode, humanAiMode, llmConfig, difficulty, autoPlayDelay } = get();

    if (assistMode === 'none') return;
    if (state.phase !== GamePhase.PLAYING) return;
    if (state.currentPlayer !== 0) return;

    if (state.turnAction === 'draw') {
      if (assistMode === 'auto') {
        clearHumanAssistAutoPlayTimeout();
        const turnId = `draw-${state.currentPlayer}-${Date.now()}-${Math.random()}`;
        set({ hintTurnId: turnId });

        // 摸牌動作不需要太長的延遲，固定 800ms 讓節奏順暢即可
        const autoPlayTimeout = setTimeout(() => {
          if (humanAssistAutoPlayTimeout === autoPlayTimeout) {
            humanAssistAutoPlayTimeout = null;
          }

          const currentStore = get();
          if (
            currentStore.hintTurnId === turnId &&
            currentStore.assistMode === 'auto' &&
            currentStore.state.phase === GamePhase.PLAYING &&
            currentStore.state.currentPlayer === 0 &&
            currentStore.state.turnAction === 'draw'
          ) {
            currentStore.drawTile();
          }
        }, 800);
        humanAssistAutoPlayTimeout = autoPlayTimeout;
      }
      return; // 摸牌階段不論是提示或託管，都不需要進行 AI 算牌
    }

    if (state.turnAction !== 'discard' && state.turnAction !== 'waiting') return;

    clearHumanAssistAutoPlayTimeout();

    const humanPlayer = state.players[0];
    const currentSelfDrawnTile = getCurrentSelfDrawnTile(get());
    const turnId = `${state.turnAction}-${state.currentPlayer}-${Date.now()}-${Math.random()}`;

    set({
      hintTurnId: turnId,
      isHintLoading: true,
      currentHint: null,
    });

    if (state.turnAction === 'discard') {
      const startDiscardAssist = () => {
        const hintPromise = humanAiMode === 'llm' && llmConfig
          ? createLLMAgent({
              provider: llmConfig.provider,
              apiKey: llmConfig.apiKey,
              model: llmConfig.model,
            }, difficulty).decide(humanPlayer, state)
          : createAI(difficulty).decideDiscard(humanPlayer, state).then((tile) => ({ tile, reasoning: null }));

        void hintPromise
          .then((result) => {
            const currentStore = get();
            const currentState = currentStore.state;

            if (
              currentStore.hintTurnId !== turnId ||
              currentState.phase !== GamePhase.PLAYING ||
              currentState.currentPlayer !== 0 ||
              currentState.turnAction !== 'discard'
            ) {
              return;
            }

            const { tile, reasoning } = result;
            set({
              currentHint: {
                action: '出牌',
                tile,
                reason: reasoning ?? undefined,
              },
              isHintLoading: false,
            });

            if (currentStore.assistMode === 'auto') {
              clearHumanAssistAutoPlayTimeout();
              const autoPlayTimeout = setTimeout(() => {
                if (humanAssistAutoPlayTimeout === autoPlayTimeout) {
                  humanAssistAutoPlayTimeout = null;
                }

                const latestStore = get();
                const latestState = latestStore.state;

                if (
                  latestStore.assistMode !== 'auto' ||
                  latestStore.hintTurnId !== turnId ||
                  latestState.phase !== GamePhase.PLAYING ||
                  latestState.currentPlayer !== 0 ||
                  latestState.turnAction !== 'discard'
                ) {
                  return;
                }

                latestStore.discardTile(tile.id);
              }, currentStore.autoPlayDelay);
              humanAssistAutoPlayTimeout = autoPlayTimeout;
            }
          })
          .catch((error) => {
            console.warn('[Fallback] 提示助手 LLM 錯誤，切換至演算法建議');
            console.error('Human assist discard error:', error);

            const currentStore = get();
            const currentState = currentStore.state;

            if (
              currentStore.hintTurnId !== turnId ||
              currentState.phase !== GamePhase.PLAYING ||
              currentState.currentPlayer !== 0 ||
              currentState.turnAction !== 'discard'
            ) {
              return;
            }

            const ai = createAI(difficulty);
            ai.decideDiscard(humanPlayer, currentState)
              .then((tile) => {
                const store = get();
                const s = store.state;

                if (
                  store.hintTurnId !== turnId ||
                  s.phase !== GamePhase.PLAYING ||
                  s.currentPlayer !== 0 ||
                  s.turnAction !== 'discard'
                ) {
                  return;
                }

                set({
                  currentHint: {
                    action: '出牌',
                    tile,
                    reason: undefined,
                  },
                  isHintLoading: false,
                });

                if (store.assistMode === 'auto') {
                  clearHumanAssistAutoPlayTimeout();
                  const autoPlayTimeout = setTimeout(() => {
                    if (humanAssistAutoPlayTimeout === autoPlayTimeout) {
                      humanAssistAutoPlayTimeout = null;
                    }

                    const latestStore = get();
                    const latestState = latestStore.state;

                    if (
                      latestStore.assistMode !== 'auto' ||
                      latestStore.hintTurnId !== turnId ||
                      latestState.phase !== GamePhase.PLAYING ||
                      latestState.currentPlayer !== 0 ||
                      latestState.turnAction !== 'discard'
                    ) {
                      return;
                    }

                    latestStore.discardTile(tile.id);
                  }, currentStore.autoPlayDelay);
                  humanAssistAutoPlayTimeout = autoPlayTimeout;
                }
              })
              .catch(() => {
                set({ isHintLoading: false, currentHint: null });
              });
          });
      };

    const winResult = checkWin(humanPlayer.hand, humanPlayer.melds);
    // Only hint a zimo when a self-drawn tile is pending; a complete
    // hand right after a claim is not a zimo (issue #31).
    if (winResult.isWin && hasPendingSelfDrawnTile(state)) {
      clearHumanAssistAutoPlayTimeout();
      const zimoTurnId = `${state.turnAction}-${state.currentPlayer}-${Date.now()}-${Math.random()}`;

      set({
        hintTurnId: zimoTurnId,
        currentHint: {
          action: '胡牌',
          reason: '已達成自摸條件。',
        },
        isHintLoading: false,
      });

      if (assistMode === 'auto') {
        const autoPlayTimeout = setTimeout(() => {
          if (humanAssistAutoPlayTimeout === autoPlayTimeout) {
            humanAssistAutoPlayTimeout = null;
          }

          const currentStore = get();
          const currentState = currentStore.state;

          if (
            currentStore.hintTurnId !== zimoTurnId ||
            currentStore.assistMode !== 'auto' ||
            currentState.phase !== GamePhase.PLAYING ||
            currentState.currentPlayer !== 0 ||
            currentState.turnAction !== 'discard'
          ) {
            return;
          }

          currentStore.winAction();
        }, autoPlayDelay);
        humanAssistAutoPlayTimeout = autoPlayTimeout;
      }

      return;
    }

      if (currentSelfDrawnTile) {
        const selfDrawnActions = getSelfDrawnActions(humanPlayer, currentSelfDrawnTile);

        if (selfDrawnActions.length > 0) {
          const selfDrawnDecisionPromise = humanAiMode === 'llm' && llmConfig
            ? createLLMAgent({
                provider: llmConfig.provider,
                apiKey: llmConfig.apiKey,
                model: llmConfig.model,
              }, difficulty).decideSelfDrawn(humanPlayer, selfDrawnActions, state)
            : createAI(difficulty).decideSelfDrawn(humanPlayer, selfDrawnActions, state);

          void selfDrawnDecisionPromise
            .then((decision) => {
              const currentStore = get();
              const currentState = currentStore.state;

              if (
                currentStore.hintTurnId !== turnId ||
                currentState.phase !== GamePhase.PLAYING ||
                currentState.currentPlayer !== 0 ||
                currentState.turnAction !== 'discard'
              ) {
                return;
              }

              if (decision.action === 'meld' && decision.meldAction) {
                const meldAction = decision.meldAction;
                let hint: HumanAssistHint;

                if (meldAction.type === 'angang') {
                  hint = {
                    action: '槓',
                    meldAction,
                    reason: humanAiMode === 'llm'
                      ? 'AI 助手建議先進行暗槓。'
                      : '演算法建議先進行暗槓。',
                  };
                } else if (meldAction.type === 'gang') {
                  hint = {
                    action: '槓',
                    meldAction,
                    reason: humanAiMode === 'llm'
                      ? 'AI 助手建議先進行補槓。'
                      : '演算法建議先進行補槓。',
                  };
                } else {
                  startDiscardAssist();
                  return;
                }

                set({ currentHint: hint, isHintLoading: false });

                if (assistMode === 'auto') {
                  clearHumanAssistAutoPlayTimeout();
                  const autoPlayTimeout = setTimeout(() => {
                    if (humanAssistAutoPlayTimeout === autoPlayTimeout) {
                      humanAssistAutoPlayTimeout = null;
                    }

                    const currentStore = get();
                    const currentState = currentStore.state;

                    if (
                      currentStore.hintTurnId !== turnId ||
                      currentStore.assistMode !== 'auto' ||
                      currentState.phase !== GamePhase.PLAYING ||
                      currentState.currentPlayer !== 0 ||
                      currentState.turnAction !== 'discard'
                    ) {
                      return;
                    }

                    executeHumanSelfDrawnKong(set, get, currentState, meldAction);
                  }, currentStore.autoPlayDelay);
                  humanAssistAutoPlayTimeout = autoPlayTimeout;
                }

                return;
              }

              startDiscardAssist();
            })
            .catch((error) => {
              console.warn('[Fallback] 提示助手 LLM 錯誤，切換至演算法建議');
              console.error('Human assist self-drawn error:', error);
              startDiscardAssist();
            });
          return;
        }
      }

      startDiscardAssist();
      return;
    }

    const lastDiscard = state.lastDiscard;
    const lastDiscardPlayer = state.lastDiscardPlayer;
    // A claim is only possible off ANOTHER player's discard; the human's
    // own discard (the ~100ms window before passAction) offers nothing.
    if (!lastDiscard || lastDiscardPlayer === null || lastDiscardPlayer === 0) {
      set({ isHintLoading: false, currentHint: null });
      return;
    }

    const canWin = canWinByClaimingDiscard(humanPlayer.hand, humanPlayer.melds, lastDiscard);
    const availableActions = getAvailableActions(
      humanPlayer,
      lastDiscard,
      state.players[lastDiscardPlayer].id,
      humanPlayer.id,
      canWin
    );

    const waitingDecisionPromise = humanAiMode === 'llm' && llmConfig
      ? createLLMAgent({
          provider: llmConfig.provider,
          apiKey: llmConfig.apiKey,
          model: llmConfig.model,
        }, difficulty).decideMeld(humanPlayer, availableActions, state)
      : createAI(difficulty).decideMeld(humanPlayer, availableActions, state);

    void waitingDecisionPromise
      .then((decision) => {
        const currentStore = get();
        const currentState = currentStore.state;

        if (
          currentStore.hintTurnId !== turnId ||
          currentState.phase !== GamePhase.PLAYING ||
          currentState.currentPlayer !== 0 ||
          currentState.turnAction !== 'waiting' ||
          !currentState.lastDiscard ||
          currentState.lastDiscardPlayer === null
        ) {
          return;
        }

        let hint: HumanAssistHint;
        if (decision.action === 'meld' && decision.meldAction) {
          if (decision.meldAction.type === 'hu') {
            hint = { action: '胡牌' };
          } else if (decision.meldAction.type === 'peng') {
            hint = { action: '碰', meldAction: decision.meldAction };
          } else if (decision.meldAction.type === 'gang') {
            hint = { action: '槓', meldAction: decision.meldAction };
          } else if (decision.meldAction.type === 'chi') {
            hint = { action: '吃', meldAction: decision.meldAction };
          } else {
            hint = { action: '過' };
          }
        } else {
          hint = { action: '過' };
        }

        if (get().hintTurnId !== turnId) {
          return;
        }

        set({ currentHint: hint, isHintLoading: false });

        if (currentStore.assistMode === 'auto') {
          clearHumanAssistAutoPlayTimeout();
          const autoPlayTimeout = setTimeout(() => {
            if (humanAssistAutoPlayTimeout === autoPlayTimeout) {
              humanAssistAutoPlayTimeout = null;
            }

            const latestStore = get();
            const latestState = latestStore.state;

            if (
              latestStore.assistMode !== 'auto' ||
              latestStore.hintTurnId !== turnId ||
              latestState.phase !== GamePhase.PLAYING ||
              latestState.currentPlayer !== 0 ||
              latestState.turnAction !== 'waiting' ||
              !latestState.lastDiscard ||
              latestState.lastDiscardPlayer === null
            ) {
              return;
            }

            if (hint.action === '胡牌') {
              latestStore.winAction();
            } else if (hint.action === '碰') {
              latestStore.pengAction();
            } else if (hint.action === '槓') {
              latestStore.gangAction();
            } else if (hint.action === '吃' && hint.meldAction) {
              latestStore.chiActionWithOption(hint.meldAction);
            } else {
              latestStore.passAction();
            }
          }, currentStore.autoPlayDelay);
          humanAssistAutoPlayTimeout = autoPlayTimeout;
        }
      })
      .catch((error) => {
        console.warn('[Fallback] 提示助手 LLM 錯誤，切換至演算法建議');
        console.error('Human assist waiting error:', error);

        const currentStore = get();
        const currentState = currentStore.state;

        if (
          currentStore.hintTurnId !== turnId ||
          currentState.phase !== GamePhase.PLAYING ||
          currentState.currentPlayer !== 0 ||
          currentState.turnAction !== 'waiting' ||
          !currentState.lastDiscard ||
          currentState.lastDiscardPlayer === null
        ) {
          return;
        }

        const ai = createAI(difficulty);
        ai.decideMeld(humanPlayer, availableActions, currentState)
          .then((decision) => {
            const store = get();
            const s = store.state;

            if (
              store.hintTurnId !== turnId ||
              s.phase !== GamePhase.PLAYING ||
              s.currentPlayer !== 0 ||
              s.turnAction !== 'waiting' ||
              !s.lastDiscard ||
              s.lastDiscardPlayer === null
            ) {
              return;
            }

            let hint: HumanAssistHint;
            if (decision.action === 'meld' && decision.meldAction) {
              if (decision.meldAction.type === 'hu') {
                hint = { action: '胡牌' };
              } else if (decision.meldAction.type === 'peng') {
                hint = { action: '碰', meldAction: decision.meldAction };
              } else if (decision.meldAction.type === 'gang') {
                hint = { action: '槓', meldAction: decision.meldAction };
              } else if (decision.meldAction.type === 'chi') {
                hint = { action: '吃', meldAction: decision.meldAction };
              } else {
                hint = { action: '過' };
              }
            } else {
              hint = { action: '過' };
            }

            if (get().hintTurnId !== turnId) {
              return;
            }

            set({ currentHint: hint, isHintLoading: false });

            if (store.assistMode === 'auto') {
              clearHumanAssistAutoPlayTimeout();
              const autoPlayTimeout = setTimeout(() => {
                if (humanAssistAutoPlayTimeout === autoPlayTimeout) {
                  humanAssistAutoPlayTimeout = null;
                }

                const latestStore = get();
                const latestState = latestStore.state;

                if (
                  latestStore.assistMode !== 'auto' ||
                  latestStore.hintTurnId !== turnId ||
                  latestState.phase !== GamePhase.PLAYING ||
                  latestState.currentPlayer !== 0 ||
                  latestState.turnAction !== 'waiting' ||
                  !latestState.lastDiscard ||
                  latestState.lastDiscardPlayer === null
                ) {
                  return;
                }

                if (hint.action === '胡牌') {
                  latestStore.winAction();
                } else if (hint.action === '碰') {
                  latestStore.pengAction();
                } else if (hint.action === '槓') {
                  latestStore.gangAction();
                } else if (hint.action === '吃' && hint.meldAction) {
                  latestStore.chiActionWithOption(hint.meldAction);
                } else {
                  latestStore.passAction();
                }
              }, currentStore.autoPlayDelay);
              humanAssistAutoPlayTimeout = autoPlayTimeout;
            }
          })
          .catch(() => {
            set({ isHintLoading: false, currentHint: null });
          });
      });
  },

  executeAITurn: async () => {
    const { state, difficulty, aiMode, llmConfig, hybridConfig } = get();
    if (state.phase !== GamePhase.PLAYING) return;
    if (state.currentPlayer === 0) {
      set({ isAITurn: false });
      return;
    }

    if (state.turnAction === 'draw') {
      // 檢查流局條件（鐵八墩規則：剩餘牌數 <= 16 張時流局）
      if (getRemainingTiles(state) <= 16) {
        clearPendingAssist(set);
        set({
          state: {
            ...state,
            phase: GamePhase.REVEAL,
            winner: null,
            winType: null,
          },
          isAITurn: false,
        });
        return;
      }

      // AI draws a tile
      let newState = nextTurn(state);
      if (newState.phase === GamePhase.GAME_OVER) {
        clearPendingAssist(set);
        set({ state: newState, isAITurn: false });
        return;
      }

      // AI 摸牌後檢查並補花
      newState = compensateFlowers(newState);

       // 檢查花牌胡牌（七搶一或八仙過海）
        const flowerWinResult = checkFlowerWin(newState);
        if (flowerWinResult.winner !== null) {
          newState = setWinner(newState, flowerWinResult.winner, 'flower');
          clearPendingAssist(set);
          set({ state: newState, isAITurn: false });
          return;
        }

      // Get the drawn tile (the tile at wall.position - 1 is the last drawn)
      const drawnTile = newState.wall.tiles[newState.wall.position - 1];
      const aiPlayer = getCurrentPlayer(newState);

      // DEBUG: log AI hand status after drawing
      const { calculateShanten } = await import('../ai/helpers');
      const aiShanten = calculateShanten(aiPlayer.hand);
      const aiMelds = aiPlayer.melds.length;
      const aiHandSize = aiPlayer.hand.length;
      const aiMeldTiles = aiPlayer.melds.reduce((s, m) => s + m.tiles.length, 0);
      const tileStr = (t: Tile) => `${t.suit[0]}${t.value}`;
      console.log(`[DEBUG AI #${newState.currentPlayer}] drawn=${drawnTile?.id} handSize=${aiHandSize} melds=${aiMelds}(${aiMeldTiles}tiles) total=${aiHandSize+aiMeldTiles} shanten=${aiShanten}`);
      console.log(`[DEBUG AI #${newState.currentPlayer} hand]`, aiPlayer.hand.map(tileStr).join(' '), '| melds:', aiPlayer.melds.map(m => m.type + ':' + m.tiles.map(tileStr).join('')).join(' '));

      // Check for self-drawn win (自摸) before other actions
      const winResult = checkWin(aiPlayer.hand, aiPlayer.melds);
      if (winResult.isWin) {
        const winState = setWinner(newState, newState.currentPlayer, 'zimo');
        clearPendingAssist(set);
        set({ state: winState, isAITurn: false });
        return;
      }

      // Check for self-drawn actions (angang, upgrade peng to gang)
      const selfDrawnActions = drawnTile ? getSelfDrawnActions(aiPlayer, drawnTile) : [];

      if (selfDrawnActions.length > 0) {
        let decision: AIDecision;

        const shouldUseLLMForSelfDrawn =
          (aiMode === 'llm' && llmConfig) ||
          (aiMode === 'hybrid' && llmConfig && hybridConfig.hu === 'llm');

        if (shouldUseLLMForSelfDrawn) {
          set({ isLLMThinking: true });
          const llmAgent = createLLMAgent({
            provider: llmConfig!.provider,
            apiKey: llmConfig!.apiKey,
            model: llmConfig!.model,
          });
          try {
            decision = await llmAgent.decideSelfDrawn(aiPlayer, selfDrawnActions, newState);
            set({ isLLMThinking: false });
          } catch (e) {
            console.warn('[Fallback] LLM 發生錯誤，自動切換至演算法 AI 代打');
            console.error('LLM self-drawn decision error:', e);
            set({ isLLMThinking: false });
            const ai = createAI(difficulty);
            decision = await ai.decideSelfDrawn(aiPlayer, selfDrawnActions, newState);
          }
        } else {
          const ai = createAI(difficulty);
          decision = await ai.decideSelfDrawn(aiPlayer, selfDrawnActions, newState);
        }

        if (decision.action === 'meld' && decision.meldAction) {
          const meldAction = decision.meldAction;

          if (meldAction.type === 'hu') {
            // Self-drawn win
            const winState = setWinner(newState, newState.currentPlayer, 'zimo');
            clearPendingAssist(set);
            set({ state: winState, isAITurn: false });
            return;
          } else if (
            meldAction.type === 'angang' ||
            (meldAction.type === 'gang' && meldAction.meld.source === 'self')
          ) {
            // Self-drawn kong (暗槓/補槓) and its replacement draw
            const meldState = performSelfDrawnKong(newState, newState.currentPlayer, meldAction);

            // 檢查花牌胡牌（七搶一或八仙過海）— the kong replacement is a
            // draw like any other and may complete the flower win.
            const flowerWinResult = checkFlowerWin(meldState);
            if (flowerWinResult.winner !== null) {
              const winState = setWinner(meldState, flowerWinResult.winner, 'flower');
              clearPendingAssist(set);
              set({ state: winState, isAITurn: false });
              return;
            }

            // 槓上開花: the replacement tile may complete the hand
            const postKongPlayer = meldState.players[meldState.currentPlayer];
            const kongWinResult = checkWin(postKongPlayer.hand, postKongPlayer.melds);
            if (kongWinResult.isWin) {
              const winState = setWinner(meldState, meldState.currentPlayer, 'zimo');
              clearPendingAssist(set);
              set({ state: winState, isAITurn: false });
              return;
            }

            set({ state: meldState });
            setTimeout(() => get().executeAITurn(), 800);
            return;
          }
        }
      }

      // No self-drawn actions or passed, continue to discard
      set({ state: newState });
      // After drawing, AI needs to discard
      setTimeout(() => get().executeAITurn(), 800);
    } else if (state.turnAction === 'discard') {
      const aiPlayer = getCurrentPlayer(state);

      if (aiMode === 'algorithm') {
        const ai = createAI(difficulty);
        const thinkTime = ai.getThinkTime();

        try {
          const tileToDiscard = await ai.decideDiscard(aiPlayer, state);
          if (tileToDiscard) {
            const newState = aiDiscardTile(state, tileToDiscard);
            // DEBUG: log discard decision result
            const aiPlayerIdx = state.currentPlayer;
            const afterHand = newState.players[aiPlayerIdx].hand;
            const tileStr = (t: Tile) => `${t.suit[0]}${t.value}`;
            console.log(`[DEBUG discardResult #${aiPlayerIdx}] discarded=${tileToDiscard.id} beforeSize=${aiPlayer.hand.length} afterSize=${afterHand.length} shanten=${calculateShanten(afterHand)} hand=${afterHand.map(tileStr).join(' ')}`);
            set({ state: newState });

            if (newState.phase === GamePhase.PLAYING) {
              if (newState.currentPlayer === 0) {
                set({ isAITurn: false });
                syncHumanAssistAfterTransition(set, get, newState);
              } else {
                setTimeout(() => get().executeAITurn(), thinkTime);
              }
            } else {
              set({ isAITurn: false });
            }
          }
        } catch (e) {
          console.error('Algorithm AI error:', e);
          fallbackAIDiscard(state, set, get);
        }
      } else if (aiMode === 'llm' && llmConfig) {
        set({ isLLMThinking: true });

        const llmAgent = createLLMAgent({
          provider: llmConfig.provider,
          apiKey: llmConfig.apiKey,
          model: llmConfig.model,
        });

        llmAgent.decide(aiPlayer, state).then((result) => {
          const currentState = get().state;
          if (currentState.phase !== GamePhase.PLAYING) {
            set({ isLLMThinking: false, isAITurn: false });
            return;
          }

          const newState = aiDiscardTile(currentState, result.tile);
          set({ state: newState, isLLMThinking: false });

          if (newState.phase === GamePhase.PLAYING) {
            if (newState.currentPlayer === 0) {
              set({ isAITurn: false });
            } else {
              setTimeout(() => get().executeAITurn(), 500);
            }
          } else {
            set({ isAITurn: false });
          }
        }).catch(async (e) => {
          console.warn('[Fallback] LLM 發生錯誤，自動切換至演算法 AI 代打');
          console.error('LLM AI error:', e);
          set({ isLLMThinking: false });
          const ai = createAI(difficulty);
          try {
          const tile = await ai.decideDiscard(aiPlayer, state);
          const newState = aiDiscardTile(state, tile);
          set({ state: newState, isAITurn: false });
          syncHumanAssistAfterTransition(set, get, newState);
        } catch (e2) {
          fallbackAIDiscard(state, set, get);
        }
      });
    } else if (aiMode === 'hybrid' && llmConfig) {
        const shouldUseLLMForDiscard = hybridConfig.discard === 'llm';

        if (shouldUseLLMForDiscard) {
          set({ isLLMThinking: true });

          const llmAgent = createLLMAgent({
            provider: llmConfig.provider,
            apiKey: llmConfig.apiKey,
            model: llmConfig.model,
          });

          llmAgent.decide(aiPlayer, state).then((result) => {
            const currentState = get().state;
            if (currentState.phase !== GamePhase.PLAYING) {
              set({ isLLMThinking: false, isAITurn: false });
              return;
            }

            const newState = aiDiscardTile(currentState, result.tile);
          set({ state: newState, isLLMThinking: false });

          if (newState.phase === GamePhase.PLAYING) {
            if (newState.currentPlayer === 0) {
              set({ isAITurn: false });
              syncHumanAssistAfterTransition(set, get, newState);
            } else {
              setTimeout(() => get().executeAITurn(), 500);
            }
            } else {
              set({ isAITurn: false });
            }
          }).catch(async (e) => {
            console.warn('[Fallback] LLM 發生錯誤，自動切換至演算法 AI 代打');
            console.error('Hybrid LLM discard error:', e);
            set({ isLLMThinking: false });
            const ai = createAI(difficulty);
            try {
              const tile = await ai.decideDiscard(aiPlayer, state);
              const newState = aiDiscardTile(state, tile);
              set({ state: newState, isAITurn: false });
              syncHumanAssistAfterTransition(set, get, newState);
            } catch (e2) {
              fallbackAIDiscard(state, set, get);
            }
          });
        } else {
          const ai = createAI(difficulty);

          try {
            const tileToDiscard = await ai.decideDiscard(aiPlayer, state);
            if (tileToDiscard) {
              const newState = aiDiscardTile(state, tileToDiscard);
              set({ state: newState });

              if (newState.phase === GamePhase.PLAYING) {
                if (newState.currentPlayer === 0) {
                  set({ isAITurn: false });
                  syncHumanAssistAfterTransition(set, get, newState);
                } else {
                  setTimeout(() => get().executeAITurn(), ai.getThinkTime());
                }
              } else {
                set({ isAITurn: false });
              }
            }
          } catch (e) {
            console.error('Hybrid algorithm discard error:', e);
            fallbackAIDiscard(state, set, get);
          }
        }
      } else {
        // No LLM config, fall back to algorithm
        const ai = createAI(difficulty);
        try {
        const tile = await ai.decideDiscard(aiPlayer, state);
        const newState = aiDiscardTile(state, tile);
        set({ state: newState, isAITurn: false });
        syncHumanAssistAfterTransition(set, get, newState);
      } catch (e2) {
        fallbackAIDiscard(state, set, get);
      }
    }
  } else if (state.turnAction === 'waiting') {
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
        : getAvailableActions(aiPlayer, state.lastDiscard!, state.players[state.lastDiscardPlayer!].id, aiPlayer.id, canWin);

      if (availableActions.length > 0) {
        let decision: AIDecision;

        const shouldUseLLMForMeld =
          (aiMode === 'llm' && llmConfig) ||
          (aiMode === 'hybrid' && llmConfig && hybridConfig.meld === 'llm');

        if (shouldUseLLMForMeld) {
          set({ isLLMThinking: true });
          const llmAgent = createLLMAgent({
            provider: llmConfig!.provider,
            apiKey: llmConfig!.apiKey,
            model: llmConfig!.model,
          });
          try {
            decision = await llmAgent.decideMeld(aiPlayer, availableActions, state);
            set({ isLLMThinking: false });
          } catch (e) {
            console.warn('[Fallback] LLM 發生錯誤，自動切換至演算法 AI 代打');
            console.error('LLM meld decision error:', e);
            set({ isLLMThinking: false });
            const ai = createAI(difficulty);
            decision = await ai.decideMeld(aiPlayer, availableActions, state);
          }
        } else {
          const ai = createAI(difficulty);
          decision = await ai.decideMeld(aiPlayer, availableActions, state);
        }

        // The decision resolved onto the snapshot captured at entry. If
        // the game moved on while the AI was thinking, abandon it instead
        // of set()ing the stale state over the fresh one (the discard-LLM
        // path re-reads the same way).
        const fresh = get().state;
        if (
          fresh.turnAction !== 'waiting' ||
          fresh.currentPlayer !== state.currentPlayer ||
          fresh.lastDiscard?.id !== state.lastDiscard?.id
        ) {
          if (fresh.phase !== GamePhase.PLAYING || fresh.currentPlayer === 0) {
            set({ isAITurn: false });
          }
          return;
        }

        if (decision.action === 'meld' && decision.meldAction) {
          let newState: GameState;
          const meldAction = decision.meldAction;

          if (meldAction.type === 'hu') {
            newState = setWinner(fresh, fresh.currentPlayer, 'dianpao');
            clearPendingAssist(set);
            set({ state: newState, isAITurn: false });
            return;
          } else if (meldAction.type === 'peng') {
            const handTileIds = meldAction.tiles.map(t => t.id);
            newState = playerPeng(fresh, fresh.currentPlayer, handTileIds, meldAction.meld.tiles);
          } else if (meldAction.type === 'gang') {
            const handTileIds = meldAction.tiles.map(t => t.id);
            newState = playerGang(fresh, fresh.currentPlayer, handTileIds, meldAction.meld.tiles);

            // 檢查花牌胡牌（七搶一或八仙過海）— the kong replacement is a
            // draw like any other and may complete the flower win.
            const flowerWinResult = checkFlowerWin(newState);
            if (flowerWinResult.winner !== null) {
              newState = setWinner(newState, flowerWinResult.winner, 'flower');
              clearPendingAssist(set);
              set({ state: newState, isAITurn: false });
              return;
            }
          } else if (meldAction.type === 'chi') {
            const handTileIds = meldAction.tiles.map(t => t.id);
            newState = playerChi(fresh, fresh.currentPlayer, handTileIds, meldAction.meld.tiles);
          } else {
            newState = skipAction(fresh);
          }

          // Win check after forming a meld from a discard. Only a kong
          // leaves a pending self-drawn tile (its replacement draw), so
          // only a kong can produce a legitimate 槓上開花 here. After
          // peng/chi the hand may be complete, but the completing tile
          // came from a discard — the player must discard (issue #31).
          if (hasPendingSelfDrawnTile(newState)) {
            const afterMeldPlayer = newState.players[newState.currentPlayer];
            const winResult = checkWin(afterMeldPlayer.hand, afterMeldPlayer.melds);
            if (winResult.isWin) {
              const winState = setWinner(newState, newState.currentPlayer, 'zimo');
              clearPendingAssist(set);
              set({ state: winState, isAITurn: false });
              return;
            }
          }

          set({ state: newState });

          if (newState.phase === GamePhase.PLAYING && newState.currentPlayer !== 0) {
            setTimeout(() => get().executeAITurn(), 500);
          } else {
            set({ isAITurn: false });
            syncHumanAssistAfterTransition(set, get, newState);
          }
          return;
        }
      }

      const newState = skipAction(state);
      set({ state: newState });

      if (newState.phase === GamePhase.PLAYING && newState.currentPlayer !== 0) {
        setTimeout(() => get().executeAITurn(), 300);
      } else {
        set({ isAITurn: false });
        syncHumanAssistAfterTransition(set, get, newState);
      }
    }
  },
}));

// Helper function for AI fallback
function fallbackAIDiscard(
  state: GameState,
  set: (state: Partial<ReturnType<typeof useGameStore.getState>>) => void,
  get: () => GameStore
) {
  const aiPlayer = getCurrentPlayer(state);
  const firstTile = aiPlayer.hand[0];
  if (firstTile) {
    const newState = aiDiscardTile(state, firstTile);
    set({ state: newState, isAITurn: false });
    syncHumanAssistAfterTransition(set, get, newState);
  } else {
    set({ isAITurn: false });
  }
}
