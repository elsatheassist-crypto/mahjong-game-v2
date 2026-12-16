# 用模擬框架追蹤、重現與測試牌局

這份指南說明如何利用模擬框架追蹤一場自動對局、重現特定牌局情境，並把重現結果寫成 Vitest 回歸測試。

## 適用範圍

模擬框架適合處理下列問題：

- 規則與計分，例如胡牌台數、吃碰槓判定、花牌、槓、槓上開花與鐵八墩。
- 演算法 AI 的決策與自動回合流程。
- 以固定 seed 重播同一場自動對局，取得結構化事件日誌。

模擬框架目前不涵蓋下列項目：

- LLM 與混合模式的自動回合也走共用引擎：決策經由 `src/ai/llmAdapter.ts` 與 `src/ai/hybridAgent.ts` 轉成 `AIAgent`，transition 與演算法模式同一條路徑（見 [issue #37](https://github.com/elsatheassist-crypto/mahjong-game-v2/issues/37)）。除錯 LLM 決策時用 store 測試並 mock `callLLM`，或把轉接後的 agent 傳給 `simulateGame()`／`stepAutoTurn()`。
- 玩家按鈕、輔助提示與自動託管的 UI 行為。這些用 store 測試與瀏覽器驗證。
- 從遊戲畫面匯出牌局。你需要把 bug 回報或畫面中的狀態寫成情境定義。

## 三個入口

| 入口 | 位置 | 用途 |
|---|---|---|
| `npm run simulate` | `scripts/simulate.mjs` | 執行完整自動對局或情境 JSON，輸出可讀事件日誌 |
| `simulateGame(options)` | `src/sim/simulate.ts` | 在測試中執行完整模擬，取得 `state`、`events`、`outcome`、`steps` |
| `stepAutoTurn(state, agent)` | `src/engine/autoTurn.ts` | 只執行一個自動回合步驟，適合檢查單步決策與轉移 |

輔助函式有 `buildScenarioState(spec)` 建立 `GameState`，以及 `formatGameLog(events)` 將事件轉成文字。兩者分別位於 `src/sim/scenario.ts` 與 `src/sim/log.ts`。

## 牌面記號與座位

牌面使用緊湊記號，程式與日誌都使用同一套代碼。

| 記號 | 意義 |
|---|---|
| `1m` 到 `9m` | 萬 |
| `1s` 到 `9s` | 索 |
| `1p` 到 `9p` | 筒 |
| `1z` 到 `4z` | 東、南、西、北 |
| `5z` 到 `7z` | 中、發、白 |
| `f1` 到 `f8` | 花牌 |

數字連寫會展開。例如 `123m` 代表 `1m 2m 3m`，`55p` 代表兩張 `5p`。欄位可以是空白或逗號分隔的字串、字串陣列，或 `{ suit, value }` 陣列。

座位索引固定如下。

| 索引 | 座位 | UI 中的角色 |
|---|---|---|
| P0 | 東 | 玩家 |
| P1 | 南 | AI |
| P2 | 西 | AI |
| P3 | 北 | AI |

模擬時，P0 也交給 AI 代理驅動。`simulateGame()` 會為四個座位建立預設演算法 AI，除非你用 `agents` 指定自訂代理。

## 描述情境 ScenarioSpec

`buildScenarioState(spec)` 在邊界解析記號並驗證牌數。它回傳可以直接餵給引擎的 `GameState`。

| 欄位 | 預設值 | 說明 |
|---|---|---|
| `players` | 四個空白座位 | 最多四個座位的陣列。每個座位可設定 `hand`、`melds`、`discards`、`flowers`、`isHuman`、`score` |
| `wall` | 未使用的完整牌牆，依 seed 洗牌 | 牌牆前端的摸牌順序，先列出的牌先摸。其餘未使用的牌會接在後面 |
| `seed` | `0` | 牌牆補牌的洗牌種子。`simulateGame` 的 `seed` 也會用於每個座位的 AI 隨機來源 |
| `phase` | `playing` | 可設為 `init`、`dealing`、`playing`、`waiting`、`reveal`、`game_over` |
| `currentPlayer` | `0` | 目前動作的玩家索引，必須是 0 到 3 |
| `turnAction` | `discard` | 可設為 `draw`、`discard`、`waiting` |
| `lastDiscard` | 無 | 最後一張被丟出的牌 |
| `lastDiscardPlayer` | 無 | 丟出最後一張牌的玩家索引 |
| `lastAction` | 無 | 例如 `draw`、`discard`、`angang`、`gang`，會影響自摸與槓上開花判定 |
| `winner`、`winType` | 無 | 建立 `reveal` 結算情境時使用 |
| `discardSequence` | 各座位的 `discards` 加上 `lastDiscard` | 中央捨牌區的順序 |
| `round`、`wind` | `1`、`east` | 局數與風位 |

`melds` 的每一項包含 `type`、`tiles` 與可選的 `source`。`type` 可以是 `chi`、`peng`、`gang`、`angang`。`source` 預設以第一張牌作為來源牌；暗槓或自摸補槓請設定 `"source": "self"`。

建立 `waiting` 情境時，必須同時提供 `lastDiscard` 與 `lastDiscardPlayer`，否則會拋出 `ScenarioError`。要讓某位玩家決定是否吃、碰、槓、胡，把 `currentPlayer` 設為該玩家。若 `currentPlayer` 等於 `lastDiscardPlayer`，引擎會視為自己剛丟出的牌，直接跳過回應。

邊界驗證會拒絕下列情況並拋出 `ScenarioError`：超過四個座位、座位索引超出 0 到 3、`waiting` 缺少 `lastDiscard` 或 `lastDiscardPlayer`、同一張非花牌超過四張、同一張花牌超過一張，以及不合法的牌面記號。

### 範例一：放銃胡牌與台數

```json
{
  "players": [
    {},
    { "hand": "123m 456m 789m 123p 55s 4s 6s" }
  ],
  "currentPlayer": 1,
  "turnAction": "waiting",
  "lastDiscard": "5s",
  "lastDiscardPlayer": 0
}
```

P1 的手牌是 16 張，等待 `5s` 完成 `456s` 與 `55s` 將牌。P0 丟出 `5s` 後，P1 可以放銃胡。執行後會看到：

```text
1. game-start (wall 127)
2. P1 win dianpao from P0
3. P1 score +1: 門清 1
4. game-end winner=P1
outcome: {"kind":"win","winner":1,"winType":"dianpao"} steps: 1
```

### 範例二：指定摸牌順序的自摸

```json
{
  "players": [
    { "hand": "123m 456m 789m 123p 555s 6s" }
  ],
  "currentPlayer": 0,
  "turnAction": "draw",
  "wall": "6s"
}
```

`wall` 的第一張牌是 `6s`，P0 在 `draw` 階段會摸到它並完成自摸。`wall` 其餘的牌會由完整牌組補上。執行後會看到：

```text
1. game-start (wall 128)
2. P0 draw 6s (wall 127)
3. P0 win zimo
4. P0 score +2: 自摸 1, 門清 1
5. game-end winner=P0
outcome: {"kind":"win","winner":0,"winType":"zimo"} steps: 1
```

牌牆剩餘 16 張以下會直接流局。若要測試摸牌與後續流程，情境的牌牆長度必須大於 16。

## 追蹤一場完整對局

用 CLI 跑一場固定 seed 的完整自動對局：

```bash
npm run simulate -- --seed 7 --games 1 --difficulty hard
```

輸出包含編號事件、結果摘要與分數。npm 與 Vite 的啟動訊息可能出現在事件之前，事件行以編號開頭。`--games` 大於 1 時，每場 seed 會依序加一。`--difficulty` 可選 `easy`、`normal`、`hard`。AI 的決策除錯訊息會輸出到 stderr，可分開導向檔案：

```bash
npm run simulate -- --seed 7 --games 1 --difficulty hard > game.log 2> ai-debug.log
```

同一組 seed、難度與情境會產生相同的事件序列、結果與步數。這是因為牌牆洗牌與每個座位的 AI 隨機決策都使用由 seed 衍生的隨機來源。不同 seed 會產生不同事件序列。

事件物件定義在 `src/core/gameLog.ts`。`formatGameLog()` 會轉成下列格式。

| 事件型別 | 主要欄位 | 文字範例 |
|---|---|---|
| `game-start` | `wallRemaining` | `game-start (wall 75)` |
| `draw` | `player`、`tile`、`wallRemaining`、`source` | `P1 draw 6p (wall 74)` |
| `flower` | `player`、`tiles` | `P0 flower [f1]` |
| `discard` | `player`、`tile` | `P0 discard 4s` |
| `meld` | `player`、`meldType`、`tiles`、`from` | `P0 碰 [1s,1s,1s] from P2` |
| `pass` | `player` | `P3 pass` |
| `win` | `player`、`winType`、`discarder` | `P3 win dianpao from P0` |
| `score` | `player`、`total`、`details` | `P3 score +1: 門清 1` |
| `draw-game` | `reason`、`wallRemaining` | `draw-game eight-piles (wall 16)` |
| `game-end` | `winner` | `game-end winner=P3` |

`draw` 的 `source` 是 `wall` 或 `kong-replacement`。`meldType` 是 `chi`、`peng`、`gang` 或 `angang`。`winType` 是 `zimo`、`dianpao` 或 `flower`。`draw-game` 的 `reason` 是 `eight-piles` 或 `wall-empty`。

若要在程式中檢查事件，直接呼叫 `simulateGame()`。`events` 是可直接序列化的陣列，`outcome` 會是 `win`、`draw` 或 `incomplete`，`state.phase` 在正常結束時是 `game_over`。

```ts
import { simulateGame } from '../sim/simulate';

const result = await simulateGame({ seed: 7, difficulty: 'hard' });
const firstP2Discard = result.events.find(
  (event) => event.type === 'discard' && event.player === 2,
);
console.log(result.outcome, firstP2Discard, result.state.winScoreBreakdown);
```

上面的 import 路徑以放在 `src/__tests__/` 的檔案為準。

## 強制指定 AI 的決策

`simulateGame()` 與 `stepAutoTurn()` 都接受符合 `AIAgent` 介面的代理。當問題取決於特定決策時，用自訂代理取代預設 AI，並只斷言你關心的行為。下列範例用自訂代理強制 P2 碰 `5p`。

```ts
import { describe, expect, it } from 'vitest';
import { createAIConfig, type AIAgent, type AIDecision } from '../ai/base';
import { stepAutoTurn } from '../engine/autoTurn';
import { buildScenarioState } from '../sim/scenario';

const scriptedP2: AIAgent = {
  config: createAIConfig('hard'),
  decideDiscard: async (player) => player.hand[0],
  decideMeld: async (_player, actions): Promise<AIDecision> => {
    const peng = actions.find((action) => action.type === 'peng');
    return peng ? { action: 'meld', meldAction: peng } : { action: 'pass' };
  },
  decideSelfDrawn: async () => ({ action: 'pass' }),
  getThinkTime: () => 0,
};

describe('scripted peng', () => {
  it('forms a peng on 5p', async () => {
    const state = buildScenarioState({
      players: [
        {},
        {},
        { hand: '55p 123m 456m 789m 123s 2z 3z' },
      ],
      currentPlayer: 2,
      turnAction: 'waiting',
      lastDiscard: '5p',
      lastDiscardPlayer: 1,
    });

    const result = await stepAutoTurn(state, scriptedP2);

    expect(result.events).toContainEqual({
      type: 'meld',
      player: 2,
      meldType: 'peng',
      tiles: ['5p', '5p', '5p'],
      from: 1,
    });
    expect(result.state.players[2].melds).toHaveLength(1);
  });
});
```

用 `simulateGame({ scenario, agents: { 2: scriptedP2 }, seed: 11 })` 可以讓指定座位使用自訂代理，其餘座位仍使用預設演算法 AI。要測試 LLM 或混合決策時，用 `createLLMBackedAgent()` 或 `createHybridAgent()` 產生符合 `AIAgent` 的代理並同樣傳入（`callLLM` 需 mock），範例見 `src/__tests__/autoturn-llm-equivalence.test.ts`。`stepAutoTurn()` 只執行一步，會回傳 `state`、`events` 與 `nextDelayMs`。`nextDelayMs` 是 store 下一次排程的延遲，`null` 代表這一步已結束自動流程。

預設 AI 的決策不是固定的。例如普通與困難 AI 會依牌效與防守評分選牌，可能優先胡牌而不是碰牌。要重現「AI 選了某個決策」的 bug，可以直接呼叫預設 AI；要驗證某個決策後面的 transition，使用自訂代理。

## 把重現結果寫成回歸測試

把重現用的情境與斷言放進 `src/__tests__/` 的測試檔。測試應確認使用者看得到的結果，例如最終階段、贏家、台數明細與事件日誌，不要只斷言內部呼叫次數。

```ts
import { describe, expect, it } from 'vitest';
import { GamePhase } from '../core/game';
import { formatGameLog } from '../sim/log';
import { simulateGame } from '../sim/simulate';

describe('issue XXX: 放銃胡牌計分', () => {
  it('scores the ron hand', async () => {
    const result = await simulateGame({
      scenario: {
        players: [
          {},
          { hand: '123m 456m 789m 123p 55s 4s 6s' },
        ],
        currentPlayer: 1,
        turnAction: 'waiting',
        lastDiscard: '5s',
        lastDiscardPlayer: 0,
      },
    });

    expect(result.outcome).toEqual({ kind: 'win', winner: 1, winType: 'dianpao' });
    expect(result.state.phase).toBe(GamePhase.GAME_OVER);
    expect(result.state.winScoreBreakdown?.total).toBe(1);
    expect(formatGameLog(result.events)).toContain('P1 win dianpao from P0');
  });
});
```

需要測試人類玩家的互動時，可以把情境塞進 store，再呼叫玩家動作：

```ts
import { useGameStore } from '../stores/gameStore';
import { buildScenarioState } from '../sim/scenario';

beforeEach(() => {
  localStorage.clear();
  useGameStore.getState().cancelAutoPlay();
  useGameStore.setState(useGameStore.getInitialState(), true);
  useGameStore.setState({
    state: buildScenarioState({
      players: [{ hand: '123m 456m 789m 123p 555s 6s' }],
      currentPlayer: 0,
      turnAction: 'draw',
      wall: '6s',
    }),
    assistMode: 'none',
  });
});

it('lets the human declare zimo', () => {
  useGameStore.getState().drawTile();
  useGameStore.getState().winAction();
  expect(useGameStore.getState().state.winType).toBe('zimo');
});
```

LLM 與混合模式的 store 測試用 `vi.mock('../ai/llm/providers', ...)` 模擬 `callLLM`，不要打真實網路請求。既有測試檔可作為範例，例如 `src/__tests__/llm-selfdrawn.test.ts` 與 `src/__tests__/human-assist-store.test.ts`，統一引擎後的新測試見 `src/__tests__/autoturn-llm-equivalence.test.ts` 與 `src/__tests__/executeAITurn-unified.test.ts`。

## 常見除錯流程

1. 收集事實：座位、`phase`、`turnAction`、各家手牌與副露、`lastDiscard` 與丟牌者、牌牆摸牌順序，以及預期與實際結果。
2. 寫成最小情境 JSON，放在 `scenarios/` 或暫存檔。只保留重現問題需要的牌。
3. 執行 `npm run simulate -- --scenario <path.json>`，確認問題是否重現。
4. 需要固定 AI 決策時，改用 `stepAutoTurn()` 或 `simulateGame()` 的 `agents` 參數。
5. 把情境與預期結果寫成 Vitest 測試，先確認測試在修正前失敗。
6. 修正 `src/core/`、`src/engine/` 或 `src/stores/` 的根因。
7. 重跑單一測試、完整測試、`npm run build` 與 `npm run lint`。
8. 若修改到按鈕、提示或畫面，另外啟動 `npm run dev`，在瀏覽器實際操作驗證。

## 常見問題

- **`ScenarioError: A 'waiting' scenario needs lastDiscard and lastDiscardPlayer`**：`turnAction` 是 `waiting` 時要補上 `lastDiscard` 與 `lastDiscardPlayer`。
- **指定了摸牌卻沒有摸到**：確認 `turnAction` 是 `draw`、`currentPlayer` 是摸牌的座位，且目標牌在 `wall` 最前面。牌牆剩餘 16 張以下會先觸發鐵八墩流局。
- **情境一直跑到 `incomplete`**：已達 `maxSteps`，預設是 2000。先確認流程是否卡住，再考慮調高 `maxSteps`。
- **出現 `Simulation made no progress` 錯誤**：自訂代理回傳了不在手牌中的牌，或 transition 沒有改變狀態。檢查自訂代理的回傳值。
- **LLM 或混合模式的 transition 與演算法模式不一致**：三種模式共用 `stepAutoTurn`，差異只應來自決策（哪張牌、碰或不碰）。先用 `autoturn-llm-equivalence` 式的等價測試定位是決策分歧還是 transition 分歧，再往下追。
- **模擬結果和 UI 不同**：模擬只覆蓋自動回合與規則。UI 的按鈕顯示、輔助提示與託管需要 store 測試與瀏覽器驗證。
- **同一 seed 仍得到不同結果**：確認沒有在情境中另外固定不同的 `seed`。`simulateGame` 的 `seed` 會控制 AI 隨機來源與牌牆補牌；若情境本身有 `seed`，牌牆補牌以情境的 `seed` 為準。比較完整對局時，比對 `events`、`outcome` 與 `steps`，不要直接比對含隨機 tile id 的整個 `state`。
- **Node 25 執行測試失敗**：改用 `NODE_OPTIONS=--no-experimental-webstorage npm test`。

## 相關檔案

- `src/engine/autoTurn.ts`：自動回合引擎與事件產生
- `src/sim/scenario.ts`：情境型別、記號解析與驗證
- `src/sim/simulate.ts`：`simulateGame()`
- `src/sim/log.ts`：`formatGameLog()`
- `src/core/gameLog.ts`：事件型別
- `src/core/tileNotation.ts`：牌面記號解析與格式化
- `src/core/rng.ts`：種子隨機數
- `scripts/simulate.mjs`：CLI 進入點
- `scenarios/score-ron.json`：放銃胡牌範例
- `src/__tests__/simulate.test.ts`、`src/__tests__/scenario.test.ts`：框架測試範例
