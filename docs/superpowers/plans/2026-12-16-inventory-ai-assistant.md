# 庫存 AI 對話 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal：**已綁定且在籍的成員，可以在入庫／出庫頁用對話（文字或照片）產生入庫／出庫預覽卡。每張卡確認後，在資料庫一次寫完（新物品、紀錄、庫存三者一起）。

**Architecture：**
- 新路由 `POST /api/inventory-assistant`，只帶兩個工具：`find_items` 與 `propose_moves`，用自己的系統提示。
- tool loop 從公基金 AI 抽成共用的 `lib/ai/tool-loop.ts`，兩邊都用它。
- 檢查與預覽計算放在純函式 `lib/inventory-ai/moves.ts`，伺服器和瀏覽器共用。
- 寫入走 SQL 函式 `inventory_apply_moves`；次數與綁定檢查走 `inventory_ai_take_quota`。

**Tech Stack：**Next.js（app router）、Supabase（anon key + 使用者 cookie，RLS）、`@anthropic-ai/sdk` beta messages、`node --test`（`npm test`）、`scripts/psql.cjs`。

**Spec：**`docs/superpowers/specs/2026-12-16-inventory-ai-assistant-design.md`

## Global Constraints

- 只用 anon key + 使用者 cookie 的 Supabase client，**不用 service role**。
- 模型 `claude-sonnet-5-5`，與公基金 AI 同一把 `ANTHROPIC_API_KEY`。
- strict 工具：nullable 參數不可以放 `enum`，所有 strict schema 合計的 union 型別參數 ≤ 16。`propose_moves` 不開 strict，`find_items` 開 strict。
- 分類只有 6 種：`廚房`、`沙龍（日用品）`、`神室（信仰）`、`藝廊（展覽）`、`中央蘭室（成員）`、`倉庫（maker、硬體）`。抽成共用常數，`app/items/new/page.tsx` 也改用它。
- 限制：每人每分鐘 6 次（記憶體計數）、每人每天 30 次（資料庫，台北日期）。一次＝送出一則訊息，在呼叫 AI 前扣。
- 照片最多 3 張，只給 AI 看，不存檔。
- 錯誤文字（原樣使用）：
  - 401 `請重新登入`
  - 403 `請先在首頁選擇你是哪位成員`
  - 429（每分鐘）`太頻繁了，請稍等一分鐘`
  - 429（每天）`今天的 AI 次數用完了（每天 30 次），請先用表單`
  - 額度用完 `AI 本月額度已用完，請先用表單`
  - 其他 502 `AI 暫時無法回應，請稍後再試`
  - 400 對話壞掉 `對話內容有問題，請開新對話`
- 出庫後的庫存 < 0 時不能寫入，卡片顯示 `庫存不足（現在 N）`。剛好 = 0 時顯示 `寫入後歸零`。
- 新物品只能入庫；名稱不可以跟現有物品重複（比對時去掉前後空白、不分大小寫）。
- 備註空白時，reason 填 `入庫`／`出庫`（同現有表單）。
- 每支 SQL 檔都要能重複執行；**先套測試庫（ref `yibo`）**，正式庫（`ojdl`）只在最後一個 task 套用。

## Review Focus

1. **同一批對同一物品出庫兩次**（例如「拿 1 瓶醬油」接著「再拿 1 瓶」，庫存是 1）：第二張卡要算出不足。→ Task 2 的 `previewMoves` 測試、Task 1 的 SQL 檢查。
2. **兩個人同時出庫最後一個**：資料庫要擋下其中一筆，不會變成負數。→ Task 1 用 `for update` 加上 SQL 檢查。
3. **寫入一張卡後，其他還沒寫的卡要用新的庫存重算「現在 → 寫入後」**。→ Task 5 的 `applyWritten` 測試。
4. **新物品名稱只差大小寫或空白**（`Coffee` 與 ` coffee `）：視為重複。→ Task 1、Task 2 的測試。
5. **小數數量**（`0.5 kg`）：要接受；0、負數、NaN、字串要拒絕。→ Task 2 的測試。

---

## File Structure

| 檔案 | 責任 |
|---|---|
| `supabase/inventory/001_inventory_ai.sql` | `inventory_apply_moves`、`inventory_ai_usage`、`inventory_ai_take_quota` |
| `supabase/inventory/001_check.sql` | 在測試庫跑的 SQL 檢查（`begin … rollback`，失敗就 raise） |
| `lib/inventory.ts` | `CATEGORIES`、`COMMON_UNITS` 共用常數 |
| `lib/inventory-ai/moves.ts` | `Move`／`InvItem` 型別、`validateMove`、`previewMoves`、`matchItems` 純函式 |
| `lib/ai/tool-loop.ts` | 從 `lib/fund-ai/agent.ts` 抽出的通用 tool loop |
| `lib/inventory-ai/tools.ts` | 工具定義與 `runTool` |
| `lib/inventory-ai/prompt.ts` | 系統提示 |
| `lib/inventory-ai/agent.ts` | `runInventoryTurn` |
| `lib/inventory-ai/handler.ts` | 請求檢查、401／403／429、錯誤對應 |
| `app/api/inventory-assistant/route.ts` | Next route，只負責接線 |
| `lib/inventory-ai/cards.ts` | 卡片狀態、`writeMove`、`applyWritten` |
| `app/inventory/chat/InventoryChat.tsx`、`MoveCard.tsx` | 對話與卡片 UI（使用庫存頁的 md-sys 樣式） |
| `app/record-in/page.tsx`、`app/record-out/page.tsx` | 加「表單／對話」切換；支援 `?quantity=`、`?note=` 預填 |

---

### Task 1: SQL：寫入、次數與綁定檢查

**Files:**
- Create: `supabase/inventory/001_inventory_ai.sql`、`supabase/inventory/001_check.sql`
- Modify: `scripts/setup-test-db.md`（補上 `records` 表的 DDL 與 RLS，照正式庫的欄位；並記錄套用 `supabase/inventory/*.sql`）

**Interfaces:**
- Produces:
  - `inventory_apply_moves(p_moves jsonb) returns jsonb`
    - 輸入：陣列，每筆 `{type:'in'|'out', itemId:int|null, newItem:{name,category,unit}|null, quantity:numeric, note:text|null}`
    - 輸出：陣列，每筆 `{recordId, itemId, stockAfter}`
  - `inventory_ai_take_quota(p_day date, p_limit int) returns text`：回傳 `'ok'`、`'not_member'` 或 `'daily_limit'`

- [ ] **Step 1：寫 `001_check.sql`。**整支包在 `begin; … rollback;` 裡，先 `set local role authenticated`，並用 `set_config('request.jwt.claims', …)` 模擬一個「已綁定且在籍」的測試成員（`select user_id from fund_members where user_id is not null and active limit 1`）。用 `do` 區塊斷言，不符就 `raise exception`：
  - 入庫 2，庫存 +2，`records.stock_after` 正確，`created_by = auth.uid()`。
  - 對庫存 1 的物品，同一次呼叫出庫兩筆各 1：整批失敗，庫存仍是 1，沒有新的 records。
  - 新物品 `' 測試咖啡 '`、分類 `廚房`、入庫 3：建立物品，庫存 3。再呼叫一次同名但大小寫或空白不同的新物品：失敗。
  - 新物品搭配 `type='out'`：失敗。分類不在 6 種內：失敗。quantity ≤ 0：失敗。
  - `inventory_ai_take_quota(current_date, 2)` 連續三次：`ok`、`ok`、`daily_limit`。
  - 把 claims 換成一個沒有綁定成員的 uuid：結果是 `not_member`。
- [ ] **Step 2：確認 ref 是 `yibo` 後，跑 check，確認它失敗。**
  Run：`node --env-file=../bhleg-inventory/.env.development.local scripts/psql.cjs -f supabase/inventory/001_check.sql`
  Expected：錯誤 `function inventory_apply_moves(jsonb) does not exist`
- [ ] **Step 3：寫 `001_inventory_ai.sql`。**
  - `inventory_apply_moves`：`language plpgsql security invoker`。
    依序處理每筆：新物品 → `insert items(..., stock 0, created_by auth.uid())`；既有物品 → `select … for update`。
    算出 `stock_after`，< 0 就 `raise exception '庫存不足：%（現在 %）'`。
    接著 `insert records(item_id, type, quantity, reason, stock_after, created_by)`，`update items set stock`。
    同名檢查用 `lower(btrim(name))`，並加上 unique index `items_name_norm_idx on items (lower(btrim(name)))`。加 index 前先查正式庫有沒有衝突：現在 5 筆都不同名。
  - `inventory_ai_usage(user_id uuid, day date, count int, primary key(user_id, day))`：開 RLS，policy 只允許 `select` 自己的列。
  - `inventory_ai_take_quota`：`security definer set search_path = public`。
    沒有在籍成員綁定 → `'not_member'`。否則用 upsert 把 `count` + 1；+1 前已經 ≥ `p_limit` → `'daily_limit'`（不再加）。
    `grant execute … to authenticated`。
- [ ] **Step 4：在測試庫套用，再跑 check，確認通過。**
  Run：先跑 `psql.cjs -f supabase/inventory/001_inventory_ai.sql` 兩次（驗證可以重複執行），再跑 `001_check.sql`。
  Expected：沒有錯誤，最後一行是 `ROLLBACK`
- [ ] **Step 5：Commit。**`feat(inventory-ai): apply moves atomically, daily quota for members`

### Task 2: 共用常數與 `moves.ts` 純函式

**Files:**
- Create: `lib/inventory.ts`、`lib/inventory-ai/moves.ts`、`lib/inventory-ai/moves.test.ts`
- Modify: `app/items/new/page.tsx`（改用 `lib/inventory.ts` 的常數）

**Interfaces:**
- Produces:
  - `CATEGORIES: readonly string[]`、`COMMON_UNITS: readonly string[]`
  - `interface InvItem { id: number; name: string; category: string; unit: string; stock: number }`
  - `interface Move { id: string; type: 'in'|'out'; itemId: number|null; newItem: { name: string; category: string; unit: string } | null; quantity: number; note: string | null }`
  - `normName(s: string): string`：`trim` 後轉小寫
  - `validateMove(raw: unknown, items: InvItem[]): { move: Move } | { errors: string[] }`：不會丟出例外
  - `previewMoves(moves: Move[], items: InvItem[]): { id: string; before: number; after: number; short: boolean }[]`：依順序累加同一物品
  - `matchItems(query: string, items: InvItem[], limit = 5): InvItem[]`：名稱去掉括號內容後，互相包含即算命中

- [ ] **Step 1：寫測試。**
  - `validateMove`：
    - 接受 `quantity: 0.5`；拒絕 `0`、`-1`、`NaN`、`'2'`。
    - `itemId` 不存在時拒絕。
    - `itemId` 和 `newItem` 都有或都沒有時拒絕。
    - 新物品分類不在 `CATEGORIES` 時拒絕。
    - 新物品搭配 `out` 時拒絕。
    - 新物品名稱與現有物品的 `normName` 相同時拒絕（`' 醬油 '`、`'醬油'`）。
    - 名稱或單位空白時拒絕。
  - `previewMoves`：醬油庫存 1，兩筆 out 各 1 → 第一筆 `{before:1, after:0, short:false}`，第二筆 `{before:0, after:-1, short:true}`。新物品的 `before` 是 0。
  - `matchItems('醬油膏', [醬油（龜甲萬 500ml）…])` 命中醬油；`matchItems('xyz', …)` 回傳 `[]`。
- [ ] **Step 2：跑測試，確認失敗。**
  Run：`node --experimental-strip-types --test lib/inventory-ai/moves.test.ts`
  Expected：FAIL，因為模組不存在
- [ ] **Step 3：實作 `lib/inventory.ts`、`moves.ts`，並改 `app/items/new/page.tsx` 的 import。**
- [ ] **Step 4：跑 `npm test` 和 `npx tsc --noEmit`，確認通過。**
- [ ] **Step 5：Commit。**`feat(inventory-ai): move validation and stock preview`

### Task 3: 抽出共用 tool loop

**Files:**
- Create: `lib/ai/tool-loop.ts`
- Modify: `lib/fund-ai/agent.ts`（改用共用的 loop，行為不變）
- Test: 沿用 `lib/fund-ai/agent.test.ts`，一字不改，必須全過

**Interfaces:**
- Produces：
  - `runToolLoop(anthropic, opts: { system: BetaTextBlockParam[]; tools: BetaTool[]; messages: MessageParam[]; runTool: (name: string, input: unknown) => Promise<{ content: string; isError: boolean }>; usage?: TurnUsage }): Promise<{ messages: MessageParam[]; text: string; notice: string | null }>`
  - 也從這個檔案匯出 `TurnUsage`；`lib/fund-ai/agent.ts` 改成轉匯出它，維持原本的 import 路徑。
  - model、max_tokens、betas、fallbacks、effort、cache_control、MAX_CALLS=8，以及四個 NOTICE 字串，全部搬過來，不要改值。

- [ ] **Step 1：搬移。**`runTurn` 只負責組 system 和 user message、建立 drafts 的 Map，然後呼叫 `runToolLoop`。
- [ ] **Step 2：跑 `npm test` 和 `npx tsc --noEmit`。**
  Expected：全過，`agent.test.ts` 沒有任何修改
- [ ] **Step 3：Commit。**`refactor(ai): share the tool loop between assistants`

### Task 4: 庫存助理的伺服器端（工具、提示、handler、route）

**Files:**
- Create：`lib/inventory-ai/tools.ts`、`prompt.ts`、`agent.ts`、`handler.ts`，以及 `tools.test.ts`、`handler.test.ts`；`app/api/inventory-assistant/route.ts`
- Modify：`middleware.ts`（如果公基金的 route 有被排除在登入轉址之外，`/api/inventory-assistant` 也照做）

**Interfaces:**
- Consumes：
  - `runToolLoop`（Task 3）
  - `validateMove`、`previewMoves`、`matchItems`、`InvItem`、`Move`（Task 2）
  - `checkBody`、`createRateLimiter`、`taipeiNow`、`SIZE_ERRORS`、`ERR_TOO_LONG`、`LIMITS`（`lib/fund-ai/limits.ts`）
  - `inventory_ai_take_quota`（Task 1）
- Produces：
  - `TOOL_DEFS`：`find_items {query: string}`，strict；`propose_moves {moves: Move[]}`，`strict: false`
  - `runTool(name, input, ctx: { items: InvItem[]; moves: Map<string, Move>; closedIds: Set<string> })`：`propose_moves` 遇到 closedIds 裡的 id 就放進 rejected，錯誤為 `這張卡已寫入或略過，請用新的 id`
  - `runInventoryTurn(anthropic, { items }, input: { history; text; images; today; weekday; moves: Move[]; closedIds: string[] }): Promise<{ messages; text; moves: Move[]; notice }>`
  - `handle(req, deps: { supabase; anthropic; limiter; now? }): Promise<Response>`
  - 回應格式：`{ messages, text, moves, notice, items: InvItem[] }`。`items` 只放 moves 有用到的物品，給卡片算預覽用。

- [ ] **Step 1：寫測試。**
  - `tools.test.ts`：
    - `TOOL_DEFS` 的名稱與順序是 `['find_items','propose_moves']`。
    - 所有 strict 工具的 union 參數 ≤ 16，而且沒有任何 `enum` 和 type 陣列放在同一個 schema 節點（照 `lib/fund-ai/tools.test.ts` 的寫法）。
    - `propose_moves` 對不合格的那筆放進 `rejected` 並附上錯誤；合格的放進 `accepted`，並存進 `ctx.moves`。
    - 輸入不是陣列時回錯誤，不會丟出例外。
    - 一次超過 30 筆時拒絕。
    - 重複使用 closedIds 裡的 id 會被拒絕。
  - `handler.test.ts`，照 `lib/fund-ai/route.test.ts` 的假 supabase 寫法：
    - 沒有 user → 401。
    - rpc 回 `not_member` → 403；rpc 回錯誤 → 403。
    - limiter 回 false → 429 每分鐘文字；rpc 回 `daily_limit` → 429 每天文字。
    - rpc 呼叫的參數必須是 `{ p_day: '2026-12-09', p_limit: 30 }`（`now` 固定在 `2026-12-09T04:00:00Z`），而且 rpc 在 anthropic 之前被呼叫。
    - Anthropic 錯誤：
      - `APIError` 400、訊息含 `usage limit` 或 `credit balance` → 502 額度文字。
      - 其他 400 → 502 對話壞掉文字。
      - 500 → 502 通用文字。
    - 成功時回 200，body 有 `moves` 和 `items`。
- [ ] **Step 2：跑這兩支測試，確認失敗。**
- [ ] **Step 3：實作。**
  - **`prompt.ts`**：寫入今天的日期、6 種分類、常用單位、全部物品（`id｜名稱｜分類｜單位｜庫存`），以及規則：
    - 名稱不確定或有相近的物品時，先用 `find_items` 查，再問使用者，不要直接提議新物品。
    - 數量要明確。
    - 只能用 `propose_moves` 提議，不能宣稱已經寫入。
    - 用繁體中文、簡短回答。
  - **`handler.ts`**：流程比照 `lib/fund-ai/handler.ts`，但：
    - 會計檢查改成 `inventory_ai_take_quota`。
    - 每分鐘上限用 `createRateLimiter(6)`，放在 route 的模組層級。
    - 物品清單從 `items` 表讀取。
    - 失敗時的 log 前綴是 `inventory-assistant failed:`，格式同公基金：錯誤名稱、status、request id、訊息前 300 字。
- [ ] **Step 4：跑 `npm test` 和 `npx tsc --noEmit`，確認通過。**
- [ ] **Step 5：真的打一次 API 做冒煙測試。**
  - 本機 `npm run dev`（連測試庫），用測試成員登入後，在瀏覽器 console 對 `/api/inventory-assistant` 送 `{"text":"拿走 1 顆蛋"}`。
  - Expected：200，`moves` 有一筆 out，`items` 含蛋。
  - 本機沒有 `ANTHROPIC_API_KEY` 的話，改在 PR 的 Vercel Preview 上測（Preview 有金鑰，而且連測試庫）。
  - 這一步不能省：上次 schema 的錯誤就是只有真的呼叫 API 才會出現。
- [ ] **Step 6：Commit。**`feat(inventory-ai): assistant route with member quota`

### Task 5: 卡片邏輯與寫入

**Files:**
- Create：`lib/inventory-ai/cards.ts`、`lib/inventory-ai/cards.test.ts`

**Interfaces:**
- Consumes：`Move`、`InvItem`、`previewMoves`（Task 2）；`inventory_apply_moves`（Task 1）
- Produces：
  - `type MoveCardState = { status: 'draft' } | { status: 'writing' } | { status: 'written'; stockAfter: number } | { status: 'failed'; error: string } | { status: 'skipped' }`
  - `writeMove(supabase, m: Move): Promise<{ itemId: number; stockAfter: number }>`：呼叫 `rpc('inventory_apply_moves', { p_moves: [m] })`。資料庫的錯誤訊息原樣丟出，例如「庫存不足：…」。
  - `applyWritten(items: InvItem[], itemId: number, stockAfter: number, newItem?: { name; category; unit }): InvItem[]`：回傳更新後的物品清單。是新物品時，把它加進清單。
  - `mergeMoves(cur: Move[], cards: Record<string, MoveCardState>, incoming: Move[]): Move[]`：同一個 id 以新的覆蓋；已寫入或已略過的 id 不再接受（這些 id 也要放進 closedIds 送回伺服器）。

- [ ] **Step 1：寫測試。**
  - `applyWritten` 之後，用 `previewMoves` 算其他卡，`before` 要用新的庫存。
  - `mergeMoves` 遇到已寫入的 id，不會被覆蓋。
  - `writeMove` 用假的 rpc 測：成功時回傳第一筆的 `stockAfter`；rpc 回 error 時丟出原本的訊息。
- [ ] **Step 2：跑測試，確認失敗。**實作後再跑 `npm test`，確認通過。
- [ ] **Step 3：Commit。**`feat(inventory-ai): move cards state and atomic write`

### Task 6: 對話 UI 接進入庫／出庫頁

**Files:**
- Create：`app/inventory/chat/InventoryChat.tsx`、`app/inventory/chat/MoveCard.tsx`
- Modify：`app/record-in/page.tsx`、`app/record-out/page.tsx`

**Interfaces:**
- Consumes：
  - `compressImage`（`lib/fund-ai/image.ts`）、`responseErrorText`、`fetchErrorText`（`lib/fund-ai/limits.ts`）
  - Task 5 的全部
  - `/api/inventory-assistant` 的回應格式（Task 4）
- Produces：`<InventoryChat entry="in" | "out" />`。兩頁共用，`entry` 只改變開場提示：
  - 入庫頁：「說說買了或收到什麼，例如：買了 3 箱水」
  - 出庫頁：「說說拿走了什麼，例如：拿走 2 包衛生紙」

- [ ] **Step 1：表單頁加上方的切換鈕「表單｜對話」，預設是表單。**
  - 切到對話時，不卸載表單的 state（用 `hidden`，同 `app/fund-v2/record/page.tsx`）。
  - 兩頁都支援 `?quantity=`、`?note=` 預填（跟現有的 `?itemId=` 並列）。
- [ ] **Step 2：做 `InventoryChat`。**
  - 訊息列表、文字框、附加照片（最多 3 張，`compressImage`）、送出。
  - 每輪送出 `{ history, text, images, moves, closedIds }`。
  - 回應裡的 `moves` 用 `mergeMoves` 合併；`items` 存在 state 裡。
  - 錯誤用 `responseErrorText` 或 `fetchErrorText` 轉成文字，顯示在對話裡。
  - 「開新對話」按鈕清空全部狀態。
- [ ] **Step 3：做 `MoveCard`。**樣式用庫存頁的 md-sys token（`border-outline`、`text-on-surface`、`caps` 等），不用 fund-v2 的樣式。
  - 標題寫「入庫」或「出庫」，物品名稱；是新物品時加上「新物品 · 分類 · 單位」。
  - 數量、單位、備註，以及 `previewMoves` 算出的「庫存 before → after」。
  - `short` 時用 Global Constraints 的文字標示，「寫入」停用；`after === 0` 時顯示「寫入後歸零」。
  - 按鈕「寫入」「修改」「略過」：
    - 寫入：呼叫 `writeMove`，成功後呼叫 `applyWritten`，卡片顯示「已寫入 · 庫存 N 單位」；失敗顯示錯誤，可以再按。
    - 修改：既有物品 → `router.push('/record-in?itemId=…&quantity=…&note=…')`，出庫則改到 `/record-out`；新物品 → `/items/new?name=…&returnTo=/record-in`。
  - 寫入中的卡片，按鈕全部停用。
- [ ] **Step 4：`npx tsc --noEmit`、`npm run lint`（只確認沒有新的警告）、`npm run build`，全部通過。**
- [ ] **Step 5：在本機或 Preview 用測試成員手動走一次。**
  - 「拿走 1 顆蛋」→ 卡片 3 → 2 → 寫入 → 已寫入。
  - 「拿走 5 顆蛋」→ 庫存不足，不能寫入。
  - 「買了 2 盒咖啡膠囊」→ AI 先問有沒有相近的；回答「新的」→ 新物品卡 → 寫入 → 物品頁出現咖啡膠囊。
  - 用沒有綁定成員的帳號 → 403 文字。
  - 結束後在測試庫刪掉這些測試資料。
- [ ] **Step 6：Commit。**`feat(inventory-ai): chat tab on inbound and outbound pages`

### Task 7: 上線

**Files:**
- Modify：`docs/superpowers/specs/2026-12-16-inventory-ai-assistant-design.md`（最後加一段「上線紀錄」）

- [ ] **Step 1：`npm test`、`npx tsc --noEmit`、`npm run build` 全過。**推上分支，開 PR，等 Vercel Preview 完成，在 Preview 上重做 Task 6 Step 5 的前兩項。
- [ ] **Step 2：正式庫套用 SQL。**
  - 確認兩個 ref 都是 `ojdl`。
  - 先查 `select lower(btrim(name)), count(*) from items group by 1 having count(*) > 1;`，確認是 0 列，unique index 才建得起來。
  - Run：`node --env-file=.env.local scripts/psql.cjs -f supabase/inventory/001_inventory_ai.sql`
  - 驗證：`select proname from pg_proc where proname in ('inventory_apply_moves','inventory_ai_take_quota');` 有 2 列。
  - **這一步要使用者先同意**（會改正式庫）。
- [ ] **Step 3：合併 PR，等正式部署完成。**用一個綁定成員的帳號送一句只查詢的話（例如「醬油還有幾瓶？」），確認回 200。Vercel Logs 裡不能有 `inventory-assistant failed`。
- [ ] **Step 4：Commit 上線紀錄。**
