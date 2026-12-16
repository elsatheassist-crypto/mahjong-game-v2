# 台灣16張麻將

可在瀏覽器遊玩的單機台灣16張麻將。支援演算法 AI、LLM AI、混合模式、玩家輔助提示、自動託管，以及無渲染牌局模擬與自訂情境測試框架。

## 系統需求

- Node.js 20、22 或 24 以上版本（Vitest 4 需求）
- npm

## 快速啟動

```bash
npm install
npm run dev
```

啟動後開啟 http://localhost:5173。

## 如何遊玩

1. 在開始畫面按「開始遊戲」使用目前設定，或先按「遊戲設定」調整選項。
2. 遊戲設定有三個分頁。
   - AI 設定：選擇 AI 模式、難度或混合模式設定。
   - 介面顯示：調整麻將大小。
   - 輔助提示：設定玩家輔助模式、輔助 AI 引擎與託管延遲。
3. 按「開始遊戲」。

### AI 模式

- **演算法（預設）**：使用本機計算，不需要 API Key。難度分為簡單（隨機出牌）、普通（基礎牌效與向聽數計算）、困難（加入防禦與讀牌）。
- **LLM**：支援 MiniMax、OpenRouter 與 Gemini。需要填入 API Key 與模型名稱，可在設定視窗按「測試 API 連線」。
- **混合模式**：針對「出牌」、「吃碰槓」、「胡牌」三類決策，各自選擇使用演算法或 LLM。使用 LLM 決策前，先在 LLM 模式設定 API Key 與模型，混合模式會套用同一份 LLM 設定。

LLM 設定儲存在瀏覽器的 `localStorage`。LLM 模式需要網路連線，部分模型可能產生費用。

### 玩家操作

- 輪到摸牌時，按「摸牌」。
- 出牌階段點擊手牌可選取，雙擊手牌直接打出。
- 可以吃、碰、槓、胡時，畫面顯示對應按鈕與「過」。
- 可以自摸、暗槓或補槓時，畫面顯示「自摸胡」或「槓」按鈕。
- 胡牌或流局後，結果畫面會顯示胡牌或流局資訊。按按鈕進入結算畫面，查看每位玩家的分數與台數明細。
- 輔助提示模式會顯示 AI 建議的操作與原因。自動託管模式會自動替玩家摸牌、出牌與回應。

### 遊戲規則重點

- 座位順序為東、南、西、北。玩家是東家（P0），其他三家依序是南家（P1）、西家（P2）、北家（P3）。
- 莊家拿 17 張牌，其他三家拿 16 張牌。胡牌牌型為 5 組面子加 1 對將，或 16 張牌加別家打出的 1 張牌。
- 吃到上家打出的牌才合法。多個玩家可以回應同一張捨牌時，依座位順序處理。
- 摸到花牌會自動補花。花牌胡牌包含八仙過海與七搶一。
- 牌牆剩餘 16 張以下時流局，也就是鐵八墩規則。

## 開發指令

```bash
npm run dev       # 啟動 Vite 開發伺服器
npm run build     # TypeScript 型別檢查與 Vite 正式建置
npm run preview   # 預覽建置結果
npm test          # 執行 Vitest 測試
npm run lint      # 執行 ESLint
npm run simulate  # 以無渲染模擬跑完整牌局或指定情境
```

在 Node 25 執行測試時，若出現 `localStorage.clear is not a function`，改用下列指令避開 Node 實驗性 webstorage 與 jsdom 的衝突：

```bash
NODE_OPTIONS=--no-experimental-webstorage npm test
```

## 模擬與除錯

`src/engine/autoTurn.ts` 提供自動回合流程，真實遊戲的三種 AI 模式（演算法、LLM、混合）與無渲染模擬共用同一套流程。LLM 與混合的決策經由 `src/ai/llmAdapter.ts` 與 `src/ai/hybridAgent.ts` 轉成 `AIAgent` 後交給引擎執行。`src/sim/` 提供可以設定手牌、副露、捨牌與摸牌順序的情境，以及確定性的完整牌局模擬與結構化事件日誌。

```bash
# 重播指定種子的完整自動對局
npm run simulate -- --seed 7 --games 1 --difficulty hard

# 執行自訂情境
npm run simulate -- --scenario scenarios/score-ron.json
```

CLI 旗標包含 `--seed <n>`（預設 1，多場時每場遞增）、`--games <n>`（預設 1）、`--difficulty easy|normal|hard`（預設 hard）、`--scenario <path.json>`。事件日誌與結算摘要輸出到 stdout，AI 的決策除錯訊息輸出到 stderr。

情境 JSON 範例：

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

牌面記號：`1m` 到 `9m` 是萬，`1s` 到 `9s` 是索，`1p` 到 `9p` 是筒，`1z` 到 `4z` 是東南西北，`5z` 到 `7z` 是中發白，`f1` 到 `f8` 是花牌。數字連寫會展開，例如 `123m` 代表 `1m 2m 3m`。`wall` 是牌牆前端的摸牌順序，未使用的牌會依 seed 洗牌後補在後面。

完整的追蹤、重現與回歸測試流程請見 [模擬除錯指南](docs/simulation-debugging-guide.md)。

## 專案結構

```text
.
├── src/
│   ├── core/           # 規則與狀態轉移：tile、wall、game、meld、win、score、player、tileNotation、gameLog、rng
│   ├── engine/         # autoTurn.ts：演算法 AI 自動回合流程
│   ├── sim/            # scenario.ts、simulate.ts、log.ts：情境、模擬與日誌
│   ├── ai/             # 演算法 AI（easy、normal、hard、helpers）與 LLM 整合（llm/）
│   ├── stores/         # gameStore.ts：唯一的 Zustand store
│   ├── components/     # React UI 元件
│   ├── utils/          # tileHelper.ts 等工具
│   ├── __tests__/      # Vitest 測試
│   ├── App.tsx         # 主應用程式與畫面
│   └── main.tsx        # Vite 進入點
├── scripts/simulate.mjs  # 無渲染模擬 CLI
├── scenarios/            # 情境 JSON 範例
├── docs/                 # 說明文件
├── AGENTS.md             # 開發規則與風格指引
└── vitest.config.ts      # Vitest 設定
```

## 架構說明

- **核心規則層 `src/core/`**：處理牌面、牌牆、遊戲狀態轉移、吃碰槓判定、胡牌與台數計算、牌面記號、種子隨機數與事件型別。這層不存取 DOM、計時器、網路或 Zustand。
- **自動回合引擎 `src/engine/autoTurn.ts`**：`stepAutoTurn(state, agent)` 是所有 AI 模式回合流程的唯一擁有者。它處理摸牌、補花、花牌胡、自摸、暗槓與補槓、槓上開花、出牌、吃碰槓胡、鐵八墩與 AI 錯誤 fallback，並回傳新的狀態、日誌事件與下一次自動回合的延遲。它不使用計時器、Zustand、DOM 或 LLM。
- **模擬框架 `src/sim/`**：`buildScenarioState()` 在邊界解析記號與驗證牌數，建立可執行的 `GameState`。`simulateGame()` 驅動四個座位直到胡牌或流局，並以 `settleReveal()` 結算。`formatGameLog()` 將事件轉成可讀文字。
- **AI 層 `src/ai/`**：`createAI(difficulty, rng?)` 建立演算法 AI。LLM 模式透過 `src/ai/llm/` 的 provider 呼叫外部 API，並在失敗時退回演算法決策。`createLLMBackedAgent()` 把 LLM 包成 `AIAgent`，`createHybridAgent()` 按 `discard`／`meld`／`hu` 路由表把每種決策分派給 LLM 或演算法，`resolveAgent()` 按 `aiMode` 選出正確的 agent。
- **狀態層 `src/stores/gameStore.ts`**：管理玩家的互動、計時器、輔助提示、自動託管、LLM 呼叫，以及 AI 回合的排程。所有 `aiMode` 的自動回合都由 `gameStore.executeAITurn()` 交給 `stepAutoTurn()` 執行，store 只保留狀態更新、計時器、`isLLMThinking` 與輔助提示同步。
- **UI 層 `src/components/` 與 `src/App.tsx`**：讀取 store 的狀態並渲染畫面，將玩家操作送回 store。

## 目前限制

- 模擬框架預設驅動演算法 AI，不會渲染 UI，也不模擬玩家的輔助提示或手動按鈕。UI 行為以 store 測試與瀏覽器實際操作驗證。要模擬 LLM 或混合決策時，把 `createLLMBackedAgent()` 或 `createHybridAgent()` 產生的 agent 傳給 `simulateGame()` 或 `stepAutoTurn()`（`callLLM` 需 mock）。
- 目前沒有從遊戲畫面匯出牌局的功能。需要重現牌局時，從 bug 回報或畫面重建情境 JSON。
- 台數計算已包含基本胡、門清、平胡、碰碰胡、清一色、混一色、字一色、大三元、大四喜、自摸、槓上開花與花牌胡。天胡、地胡、人胡、海底撈月、河底撈魚與搶槓胡目前只有計分規則定義，尚無觸發流程，詳見 `src/core/score.ts` 的註解。
- 專案沒有 React 測試套件。UI 行為透過 store 測試與瀏覽器操作驗證。

## 技術棧

- TypeScript，啟用嚴格型別檢查
- React 18
- Zustand 5
- Tailwind CSS 3
- Vite 6
- Vitest 4 與 jsdom
- 麻將外觀以 Unicode 字元繪製，不需要外部圖檔

## 開發規則

修改 `src/core/` 時保持規則函式不依賴 DOM、計時器、網路或 store。副作用與非同步流程放在 store 或引擎。更多規則見 [AGENTS.md](AGENTS.md)。
