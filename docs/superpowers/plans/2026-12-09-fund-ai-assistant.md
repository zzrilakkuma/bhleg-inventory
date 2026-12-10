# 公基金 AI 記帳助理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在「記」頁新增「對話」分頁：會計用文字或發票照片和 Claude 對話，AI 產生支出／收入／轉帳草稿與預覽，會計確認後以現有寫入流程寫入；也能回答唯讀帳務查詢。

**Architecture:** 伺服器 route `/api/fund-assistant` 以會計本人的 Supabase session 驗證身分，跑一個手寫的 Claude 工具迴圈（唯讀查詢工具＋`propose_entries` 輸出草稿），回傳助理文字、草稿與完整訊息歷史。瀏覽器把草稿交給現有 `buildExpenseWrite`／`buildIncomeWrite`／`buildTransferWrite` 產生預覽；會計按「寫入」後由瀏覽器呼叫 `insertTransaction(..., 'ai')`（RLS 照常）。AI 沒有寫入能力。

**Tech Stack:** Next.js 16 App Router、React 19、Supabase（`@supabase/ssr`、`@supabase/supabase-js`）、`@anthropic-ai/sdk`（新增）、Node `node:test`（`npm test`）。

**Spec:** `docs/superpowers/specs/2026-12-09-fund-ai-assistant-design.md`

## Global Constraints

- 模型：`claude-sonnet-5-5`（使用者指定 Sonnet）。不得改用其他模型。
- 呼叫：`client.beta.messages.create`，帶 `betas: ["server-side-fallback-2026-07-01"]`、`fallbacks: "default"`（Sonnet 5.5 被拒時伺服器端自動改用後備模型）；`output_config: { effort: "medium" }`；不送 `thinking`（預設 adaptive；`{type:"disabled"}` 在此模型會 400）；不送 `temperature`／`top_p`／`top_k`；`max_tokens: 8000`；頂層 `cache_control: { type: "ephemeral" }`。
- 不可使用 `tool_choice: {type:"any"|"tool"}`（此模型 400）；用預設 `auto`，在 system prompt 指示何時呼叫 `propose_entries`。所有自訂工具 `strict: true`、`additionalProperties: false`、列出 `required`。
- 歷史：每回合把 API 回傳的 `response.content` 原封不動放回 `messages`（含 thinking 區塊）；跨回合由瀏覽器保存並原封不動送回，伺服器與瀏覽器都不得改寫、刪減既有訊息（preserved thinking 的歷史編輯檢查會 400）。圖片留在歷史中，靠快取降低成本。
- 工具迴圈最多 8 次模型呼叫；超過即結束並回傳已有內容與提示「請把問題拆小一點」。
- `stop_reason`：`end_turn` 結束；`tool_use` 執行工具；`pause_turn` 附上 content 後繼續；`max_tokens` 結束並提示；`refusal` 結束並回傳「這則訊息無法處理，請換個說法」。
- 來源：AI 寫入的交易 `source = 'ai'`（含經由「在表單中編輯」送出者）。不存原始訊息、不存照片、不存對話。
- 只有 `fund_is_accountant()` 為真的使用者可用；route 一律用會計本人 session（anon key＋cookie），不得使用 `SUPABASE_SERVICE_ROLE_KEY`。
- 收入來源允許：`donation`、`salon`、`event`、`kitchen`、`reinject`、`refund`、`interest`、`inkind`、`other`；**`loan` 一律拒絕**。
- 照片：瀏覽器端縮到長邊 ≤ 1568px、JPEG（quality 0.8）；每則訊息最多 3 張、每張壓縮後 ≤ 400KB；整個請求 body ≤ 3.5MB，超過時提示「對話太長，請開新對話」並提供「開新對話」按鈕（Vercel 函式 body 上限 4.5MB）。
- 速率：每位會計每分鐘最多 10 則請求（記憶體內計數）。
- 相對日期以 Asia/Taipei 解讀；每則使用者訊息前由伺服器加上 `（今天：YYYY-MM-DD 星期X，台北時間）`，不放進 system prompt（保護快取前綴）。
- 環境變數：`ANTHROPIC_API_KEY`（Vercel Production＋Preview，Secret；本機 `.env.development.local`）。
- 文字一律繁體中文；沿用現有 UI 元件（`app/fund-v2/ui.tsx`）與色彩。
- 測試：`npm test`（`lib/**/*.test.ts`、`scripts/**/*.test.ts`），型別 `npx tsc --noEmit`，建置 `npx next build`。

## Review Focus

1. **重複點擊／重複寫入**：快速連點「寫入」或「全部寫入」不得寫兩次；寫入中按鈕停用，已寫入的卡片不能再寫。→ Task 8 測試 `cardState` 轉移。
2. **參照失效**：草稿指向不存在或已停用的成員／科目／存放（AI 幻想的 id、或成員已退出）時，預覽卡顯示錯誤且不能寫入，而不是丟例外讓整個對話壞掉。→ Task 3 測試 `validateDraft`。
3. **跨月／跨年日期**：1 月初說「12/31 的電費」要解讀成去年；未來日期（今天之後）要擋下。→ Task 3 測試日期驗證；Task 6 的 system prompt 明寫規則。
4. **全部寫入部分失敗**：第 2 筆失敗不影響第 1、3 筆；失敗訊息標在該卡；對應應付標記失敗時交易保留並提示。→ Task 8 測試 `writeDrafts`。
5. **登入過期／非會計**：對話中 session 過期回 401，畫面顯示「請重新登入」而不是空白；一般成員直接打 API 回 403。→ Task 7 測試。

---

### Task 1: 來源 `ai` 與寫入入口

**Files:**
- Create: `supabase/fund/012_ai_source.sql`
- Modify: `lib/fund-insert.ts`、`lib/fund-db.ts`
- Test: `lib/fund-insert.test.ts`

**Interfaces:**
- Produces: `insertTransactionWith(client, tx, lines, sub?, source?: TxSource): Promise<{ id: number }>`；`insertTransaction(tx, lines, sub?, source?: TxSource)`；`export type TxSource = 'admin' | 'ai'`（`lib/fund-db.ts`）。預設 `'admin'`。

- [ ] **Step 1: 寫失敗測試** `insertTransactionWith writes source ai when given`：用現有假 client，呼叫 `insertTransactionWith(fake, tx, lines, undefined, 'ai')`，斷言 insert 進 `fund_transactions` 的列 `source === 'ai'`；另一個測試不給 source 時仍為 `'admin'`。
- [ ] **Step 2:** `npm test` → 新測試 FAIL。
- [ ] **Step 3:** 實作參數；migration：

```sql
alter table fund_transactions drop constraint if exists fund_transactions_source_check;
alter table fund_transactions add constraint fund_transactions_source_check
  check (source = any (array['form','admin','import','ai']));
```

先用 `node --env-file=.env.local scripts/psql.cjs -c "select conname from pg_constraint where conrelid='fund_transactions'::regclass and pg_get_constraintdef(oid) ilike '%source%'"` 確認現有 constraint 名稱，與上面不同就改用實際名稱。**此時只套用到測試專案（Task 2 之後）**；正式資料庫在切換日套用（Task 10）。
- [ ] **Step 4:** `npm test && npx tsc --noEmit` → PASS。
- [ ] **Step 5:** Commit `feat(fund-ai): ai transaction source`。

---

### Task 2: 測試環境

**Files:**
- Create: `scripts/setup-test-db.md`（步驟紀錄，不含任何密碼或金鑰）
- Create（不進版控）：`.env.development.local`

**Interfaces:**
- Produces: 測試 Supabase 專案 `bhleg-inventory-test`（已套用 `supabase/fund/001`–`012`、匯入總表、兩個假帳號）；Vercel Preview 環境變數指向它；本機 `next dev` 指向它。

- [ ] **Step 1:** `npx supabase@latest projects create bhleg-inventory-test --org-id <與正式專案相同的 org> --region <與正式相同> --db-password <隨機產生，只存在 .env.development.local>`；等狀態 `ACTIVE_HEALTHY`。
- [ ] **Step 2:** 依序以 psql 套用 `supabase/fund/001_schema.sql` … `012_ai_source.sql`（連線字串取自新專案；不可指向正式專案——每次執行前印出 project ref 的前 4 碼核對）。另建 `items` 表（`/api/ping` 用；結構以正式專案 `\d items` 為準）。
- [ ] **Step 3:** 部署 `supabase/functions/login-with-name` 與其 `_shared` 到測試專案。
- [ ] **Step 4:** 用 `scripts/import-ledger.ts --reset --csv=<最新總表 CSV>`，以 `--env-file=.env.development.local` 執行（不是 `.env.local`）；期望 `IMPORT OK`。
- [ ] **Step 5:** 建兩個帳號：「測試會計」（插入 `fund_roles` role=accountant）、「測試成員」。密碼隨機，交給使用者，不寫進 repo。
- [ ] **Step 6:** Vercel：`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY` 的 **Preview** 值改為測試專案（Production 不動）；新增 `ANTHROPIC_API_KEY`（Production＋Preview，Secret，值由使用者提供）。
- [ ] **Step 7: 驗證**：`npx vercel@latest env ls` 顯示 Preview 與 Production 值不同（只比對名稱與環境，不印值）；本機 `npm run dev` 用測試會計登入可看到「算」頁小結 = 測試匯入的最終值。
- [ ] **Step 8:** Commit `chore(fund-ai): test database setup notes`。

---

### Task 3: 草稿模型與轉換

**Files:**
- Create: `lib/fund-ai/draft.ts`
- Test: `lib/fund-ai/draft.test.ts`

**Interfaces:**
- Consumes: `buildExpenseWrite`、`buildIncomeWrite`、`buildTransferWrite`、`slotsFrom`、`expenseImpact`（現有）；`Refs`、`Snapshot`（`lib/fund-v2/api.ts`）。
- Produces:

```ts
export type DraftKind = 'expense' | 'income' | 'transfer';
export interface ExpenseDraft { kind: 'expense'; id: string; date: string; amount: number; vendor: string;
  description: string; storageId: number | null; advancerId: number | null; accountId: number;
  tags: string[]; voucher: string; note: string; payableId: number | null; guessed: string[]; notes: string }
export interface IncomeDraft { kind: 'income'; id: string; date: string; amount: number;
  source: Exclude<IncomeSource, 'loan'>; memberId: number | null; payerId: number | null;
  method: 'transfer' | 'cash'; last5: string; handlerId: number | null; storageId: number;
  allocations: { accountId: number; amount: number }[]; months: string[]; description: string;
  message: string; guessed: string[]; notes: string }
export interface TransferDraft { kind: 'transfer'; id: string; date: string; amount: number;
  from: { kind: 'storage' | 'account'; id: number }; to: { kind: 'storage' | 'account'; id: number };
  decisionRef: string; guessed: string[]; notes: string }
export type Draft = ExpenseDraft | IncomeDraft | TransferDraft;
export function validateDraft(d: Draft, refs: Refs, today: string): string[]   // 空陣列 = 可寫入
export function draftToWrite(d: Draft, refs: Refs, snapshot: Snapshot | null, seq?: number):
  { tx: NewTransaction; lines: NewLine[]; sub?: { table: string; row: Record<string, unknown> } }
```

- [ ] **Step 1: 寫失敗測試**（用現有測試裡的 refs 夾具或自建最小 refs）：
  - `expense draft with advancer becomes off-ledger unclaimed`：`draftToWrite` 結果 `tx.off_ledger === true`、`lines.length === 0`、`sub.row.claim_status === 'unclaimed'`。
  - `expense draft with storage writes one negative line`：`lines` = `[{ account_id, storage_id, amount: -649 }]`。
  - `donation draft covering two months`：`sub.table === 'fund_donations'`、`sub.row.months` = `['2026-12','2027-01']`。
  - `salon income draft allocates remainder to main`：與 `buildIncomeWrite` 相同結果。
  - `transfer draft matches buildTransferWrite`：與直接呼叫結果深等。
  - `validateDraft rejects unknown or inactive ids`：不存在的 `memberId`／停用的 `storageId` → 回傳含欄位名稱的錯誤字串。
  - `validateDraft rejects future dates and non-positive amounts`：`today='2026-12-09'`，`date='2026-12-10'` → 錯誤；`amount: 0` → 錯誤。
  - `validateDraft rejects loan income`：`source: 'loan'`（以型別斷言繞過）→ 錯誤 `不支援借款`。
  - `expense without storage and advancer is invalid`：→ 錯誤 `缺少存放或代墊人`。
- [ ] **Step 2:** `npm test` → FAIL。
- [ ] **Step 3:** 實作；`draftToWrite` 只做 id → 物件查找後呼叫現有 builder，不重寫任何計算。
- [ ] **Step 4:** `npm test && npx tsc --noEmit` → PASS。
- [ ] **Step 5:** Commit `feat(fund-ai): draft model and conversion to writes`。

---

### Task 4: 重複與應付比對

**Files:**
- Create: `lib/fund-ai/duplicates.ts`
- Test: `lib/fund-ai/duplicates.test.ts`

**Interfaces:**
- Consumes: `ExpenseDraft`（Task 3）、`FundTemplate`（`lib/fund.ts`）。
- Produces:

```ts
export interface PastExpense { transaction_id: number; occurred_on: string; vendor: string; amount: number; voucher_no: string }
export interface OpenPayable { id: number; title: string; amount: number; template_id: number | null; vendor: string | null }
export function findDuplicates(d: ExpenseDraft, past: PastExpense[]): { transactionId: number; reason: 'voucher' | 'vendor-amount' }[]
export function matchPayable(d: ExpenseDraft, open: OpenPayable[], templates: FundTemplate[]): OpenPayable | null
```

- [ ] **Step 1: 寫失敗測試**：同發票號碼（忽略空白與大小寫）→ `voucher`；空發票號碼不比對；同店家、金額相同、日期相差 ≤ 3 天 → `vendor-amount`，相差 4 天 → 無；`matchPayable`：草稿店家等於應付 `vendor` 或其模板 `vendor`，且金額相等 → 回傳；金額相差 ≤ 5% 也算；多筆符合時取 `id` 最小者；無則 `null`。
- [ ] **Step 2:** FAIL。
- [ ] **Step 3:** 實作（純函式）。
- [ ] **Step 4:** PASS。
- [ ] **Step 5:** Commit `feat(fund-ai): duplicate and payable matching`。

---

### Task 5: AI 工具（定義與執行）

**Files:**
- Create: `lib/fund-ai/tools.ts`
- Test: `lib/fund-ai/tools.test.ts`

**Interfaces:**
- Consumes: Task 3 `validateDraft`；Task 4 全部；現有 `getOpenPayables`、`getOutstandingLoans`、`getAdvancesOwed`、`getUnclaimedExpenses`、`getDonationsForMonths`、`unpaidMembers`、`fund_tx_snapshots`。
- Produces:

```ts
export const TOOL_DEFS: Anthropic.Beta.BetaTool[]   // 固定順序：find_similar, check_duplicates, query_balances, query_totals, query_donations, query_obligations, propose_entries
export interface ToolCtx { supabase: SupabaseClient; refs: Refs; today: string; drafts: Map<string, Draft> }
export async function runTool(name: string, input: unknown, ctx: ToolCtx): Promise<{ content: string; isError: boolean }>
```

- 每個工具的 `content` 是 JSON 字串（緊湊、只含必要欄位），最多 30 筆。
- `find_similar` input：`{ vendor: string, keyword: string, memberId: number | null, limit: integer 1–10 }`，回傳過去的帳（日期、店家、金額、科目、存放、代墊人、標籤）。
- `check_duplicates` input：`{ draftId: string }`（查 ctx.drafts），回傳 `findDuplicates`＋`matchPayable` 結果。
- `query_balances` input：`{ date: string | null }`，回傳該日最後一筆快照的各科目、各存放餘額（名稱＋金額）。
- `query_totals` input：`{ from: string, to: string, kind: 'expense'|'income'|'all', tag: string|null, vendor: string|null, accountId: number|null }`，加總在工具內完成，回傳 `{ total, count, top: [...] }`。
- `query_donations` input：`{ month: string }`，回傳已繳名單（成員、金額）與 `unpaidMembers` 結果。
- `query_obligations` input：`{}`，回傳未付應付、借款餘額、代墊未請款合計與明細。
- `propose_entries` input：`{ entries: Draft[] }`（JSON schema 以 Task 3 介面為準，`kind` 用 enum 區分，`income.source` enum 不含 `loan`）。執行：逐筆 `validateDraft`；合格者以 `id` 存入 `ctx.drafts`（同 id 覆蓋＝對話修改）；回傳 `{ accepted: [...ids], rejected: [{ id, errors }] }`，有 rejected 時 `isError: false`（讓模型自行修正）。

- [ ] **Step 1: 寫失敗測試**（假 supabase client 回固定資料）：`TOOL_DEFS` 每個都有 `strict: true` 且 schema `additionalProperties: false`；`query_totals` 對 3 筆假支出回傳正確 `total`；`propose_entries` 接受合格草稿並拒絕 `loan`；同 id 第二次提交覆蓋前一次；未知工具名 → `isError: true`；`query_balances` 在 `date` 早於第一筆時回傳全 0。
- [ ] **Step 2:** FAIL。
- [ ] **Step 3:** 實作。所有查詢用 `ctx.supabase`（會計 session），不得 insert／update／delete。
- [ ] **Step 4:** PASS。
- [ ] **Step 5:** Commit `feat(fund-ai): read-only tools and propose_entries`。

---

### Task 6: 對話迴圈與 system prompt

**Files:**
- Create: `lib/fund-ai/agent.ts`、`lib/fund-ai/prompt.ts`
- Modify: `package.json`（新增 `@anthropic-ai/sdk`）
- Test: `lib/fund-ai/agent.test.ts`

**Interfaces:**
- Consumes: Task 5 `TOOL_DEFS`、`runTool`、`ToolCtx`。
- Produces:

```ts
export function buildSystemPrompt(refs: Refs): string            // prompt.ts；只含穩定內容，無日期
export interface TurnInput { history: Anthropic.Beta.BetaMessageParam[]; text: string; images: { mediaType: 'image/jpeg'; data: string }[]; today: string; weekday: string; drafts: Draft[] }
export interface TurnResult { messages: Anthropic.Beta.BetaMessageParam[]; text: string; drafts: Draft[]; notice: string | null }
export async function runTurn(anthropic: Pick<Anthropic, 'beta'>, ctx: Omit<ToolCtx, 'drafts'>, input: TurnInput): Promise<TurnResult>
```

- system prompt 必含：角色（巢穴公基金會計助理，繁體中文）；參照表（科目、存放、成員暱稱／本名、經手人、代墊人、標籤、固定項目模板，以 id＋名稱列出）；規則：記帳意圖 → 先 `find_similar`，再 `propose_entries`，再 `check_duplicates`；不確定的欄位填最可能值並列入 `guessed`；只有金額或日期無從判斷時才反問；`MM/DD` 若晚於今天則視為去年；不支援借款、付應付、請款、結算，遇到時請會計用表單；數字一律來自工具結果，不自行加總；回覆簡短。
- 每則新使用者訊息內容：`[...images, { type:'text', text: '（今天：' + today + ' ' + weekday + '，台北時間）\n' + text }]`；若 `input.drafts` 非空，前面再加一段文字列出目前未寫入草稿的 JSON（供對話修改）。

- [ ] **Step 1: 寫失敗測試**（假 anthropic：`beta.messages.create` 依序回傳預錄的 message）：
  - `runs tools until end_turn`：第一次回 `tool_use(find_similar)`，第二次 `tool_use(propose_entries)`，第三次 `end_turn` 文字 → `drafts.length === 1`、`messages` 依序為 user、assistant、user(tool_result)、assistant、user(tool_result)、assistant。
  - `passes assistant content back unchanged`：第二次請求的 `messages[1].content` 與第一次回應的 `content` 深等（含 thinking 區塊）。
  - `request params`：每次呼叫的參數含 `model: 'claude-sonnet-5-5'`、`betas: ['server-side-fallback-2026-07-01']`、`fallbacks: 'default'`、`output_config: { effort: 'medium' }`、`cache_control: { type: 'ephemeral' }`、`max_tokens: 8000`，且沒有 `thinking`、`tool_choice`、`temperature`。
  - `stops after 8 model calls`：假 client 永遠回 tool_use → 呼叫恰 8 次，`notice` 為 `請把問題拆小一點`。
  - `refusal returns notice`：`stop_reason: 'refusal'` → `notice === '這則訊息無法處理，請換個說法'`。
  - `parallel tool_use blocks return results in one user message`。
  - `history is not modified`：傳入的 `history` 陣列內容在呼叫後與原本深等，且結果 `messages` 以它為前綴。
- [ ] **Step 2:** FAIL。
- [ ] **Step 3:** `npm install @anthropic-ai/sdk`；實作手寫迴圈（照 claude-api skill 的 TypeScript manual loop；型別用 `Anthropic.Beta.BetaMessageParam`、`BetaToolResultBlockParam`；不自訂 SDK 已有的型別）。
- [ ] **Step 4:** PASS；`npx tsc --noEmit` PASS。
- [ ] **Step 5:** Commit `feat(fund-ai): agent loop and system prompt`。

---

### Task 7: API route、權限與限制

**Files:**
- Create: `app/api/fund-assistant/route.ts`、`lib/fund-ai/limits.ts`
- Test: `lib/fund-ai/limits.test.ts`、`lib/fund-ai/route.test.ts`（測 handler 純函式）

**Interfaces:**
- Consumes: Task 6 `runTurn`；`getRefs`。
- Produces: `POST /api/fund-assistant`，body `{ history, text, images, drafts }`，回 `200 { messages, text, drafts, notice }`；錯誤 `401 { error: '請重新登入' }`、`403 { error: '只有會計可以使用' }`、`413 { error: '對話太長，請開新對話' }`、`429 { error: '太頻繁了，請稍等一分鐘' }`、`502 { error: 'AI 暫時無法回應，請稍後再試' }`。
- `limits.ts`：`export const LIMITS = { maxImages: 3, maxImageBytes: 400_000, maxBodyBytes: 3_500_000, perMinute: 10 }`；`checkBody(body: unknown, rawLength: number): string | null`；`createRateLimiter(perMinute: number, now?: () => number): (userId: string) => boolean`。
- route 內把邏輯放在 `export async function handle(req, deps)`（deps 注入 supabase、anthropic、limiter），`POST` 只負責組 deps；`export const runtime = 'nodejs'`、`export const maxDuration = 60`。

- [ ] **Step 1: 寫失敗測試**：`checkBody` 對 4 張圖、單張 > 400KB（以 base64 長度 × 3/4 計）、body > 3.5MB、缺 `text` 且無圖各回錯誤字串；rate limiter 第 11 次回 false，61 秒後恢復；`handle`：無 user → 401；`rpc('fund_is_accountant')` 為 false → 403；anthropic 丟 `Anthropic.APIError` → 502；正常 → 200 且呼叫 `runTurn` 一次。
- [ ] **Step 2:** FAIL。
- [ ] **Step 3:** 實作；server client 用 `@supabase/ssr` 的 `createServerClient`＋`next/headers` cookies（照 `middleware.ts` 的設定方式）。
- [ ] **Step 4:** PASS；`npx tsc --noEmit` PASS。
- [ ] **Step 5:** Commit `feat(fund-ai): assistant api route with auth and limits`。

---

### Task 8: 對話分頁與預覽卡

**Files:**
- Create: `app/fund-v2/record/ChatPanel.tsx`、`app/fund-v2/record/DraftCard.tsx`、`lib/fund-ai/image.ts`、`lib/fund-ai/cards.ts`
- Modify: `app/fund-v2/record/page.tsx`（`MODES` 新增 `{ k: 'chat', label: '對話' }`）
- Test: `lib/fund-ai/image.test.ts`、`lib/fund-ai/cards.test.ts`

**Interfaces:**
- Consumes: Task 3（`draftToWrite`、`validateDraft`）、Task 4、Task 1 `insertTransaction(..., 'ai')`、`markPayablePaid`、`nextSeq`、`expenseImpact`、`afterTransfer`。
- Produces:

```ts
// image.ts
export function fitSize(w: number, h: number, maxEdge = 1568): { w: number; h: number }
export async function compressImage(file: File): Promise<{ mediaType: 'image/jpeg'; data: string; bytes: number }>
// cards.ts
export type CardState = { status: 'draft' } | { status: 'writing' } | { status: 'written'; txId: number; warning: string | null } | { status: 'failed'; error: string } | { status: 'skipped' }
export function nextCardState(s: CardState, ev: 'write' | 'ok' | 'fail' | 'skip', payload?: { txId?: number; error?: string; warning?: string | null }): CardState
export async function writeDrafts(ids: string[], deps: { getDraft(id: string): Draft; write(d: Draft): Promise<{ txId: number; warning: string | null }> }, onState: (id: string, s: CardState) => void): Promise<void>
```

- `write(d)`：查同日 seq → `draftToWrite` → `insertTransaction(..., 'ai')`；若 `payableId` 不為 null：寫入前查該應付仍 open（否則清掉 `payableId` 並把 warning 設為「應付已被處理，未標記」）；寫入後 `markPayablePaid`，失敗時交易保留、warning `支出已寫入，但應付未標記：<原因>`。
- 卡片內容照 spec「預覽卡」示意；推測欄位黃色；`validateDraft` 有錯時顯示錯誤、隱藏「寫入」；重複警告與對應應付（含「取消對應」）。
- 對話：訊息列表、輸入框、📷 按鈕（`<input type="file" accept="image/*" capture="environment" multiple>`）、「開新對話」。歷史 `messages` 存在元件 state，原封不動送回。

- [ ] **Step 1: 寫失敗測試**：`fitSize(4032,3024)` → `{w:1568,h:1176}`、小圖不放大；`nextCardState`：`draft→write→writing`、`writing→write` 不變（防連點）、`written` 收到任何事件不變、`failed→write→writing`；`writeDrafts` 三筆中第二筆 write 丟錯 → 狀態依序 1 written、2 failed、3 written，且三筆是依序（非同時）寫入。
- [ ] **Step 2:** FAIL。
- [ ] **Step 3:** 實作純函式與元件。
- [ ] **Step 4:** PASS；`npx tsc --noEmit && npx next build` PASS。
- [ ] **Step 5: 手動驗證（測試環境）**：`npm run dev`（連測試 DB）用測試會計登入，375px 寬：說「昨天全聯咖啡豆 649 蘭室代墊」→ 一張卡、代墊未請款、黃色推測欄位；按寫入 → 卡變已寫入、零用金不變（帳外）；說「12 月華南貸款 17434 郵局付」→ 卡顯示對應應付；寫入後應付頁該筆變已付；上傳一張發票照片 → 讀出店名金額；問「沙龍專款還剩多少」→ 數字與「算」頁一致。
- [ ] **Step 6:** Commit `feat(fund-ai): chat tab with draft preview cards`。

---

### Task 9: 在表單中編輯

**Files:**
- Modify: `app/fund-v2/record/ExpenseForm.tsx`、`IncomeForm.tsx`、`TransferForm.tsx`、`page.tsx`
- Create: `lib/fund-ai/prefill.ts`
- Test: `lib/fund-ai/prefill.test.ts`

**Interfaces:**
- Consumes: Task 3 草稿型別。
- Produces: 三張表單新增可選 prop `draft?: ExpenseDraft | IncomeDraft | TransferDraft`、`source?: TxSource`；`page.tsx` 以 state 持有 `{ mode, draft }`，卡片「在表單中編輯」呼叫 `onEdit(draft)` 切分頁。`prefill.ts`：`expenseFormState(d: ExpenseDraft): { amount: string; vendor: string; description: string; from: number | 'advance'; advancerId: number | null; tags: string[]; voucher: string; note: string; date: string; accountId: number }`，`incomeFormState`、`transferFormState` 同理（回傳各表單 `useState` 的初值）。
- 有 `payableId` 的支出草稿：`ExpenseForm` 以該應付走既有的應付流程（同 `?payable=` 的預填與送出後標記已付），且 `source='ai'`。

- [ ] **Step 1: 寫失敗測試**：三個 `*FormState` 對代表性草稿回傳的初值（代墊 → `from: 'advance'`；奉納多月 → months；轉帳 from/to）。
- [ ] **Step 2:** FAIL。
- [ ] **Step 3:** 實作；表單只在 mount 時讀 `draft` 初始化，之後照舊；送出時用 `source ?? 'admin'`。
- [ ] **Step 4:** PASS；`npx tsc --noEmit && npx next build` PASS；手動：從卡片帶入表單、改金額送出，帳本該筆 `source='ai'`。
- [ ] **Step 5:** Commit `feat(fund-ai): edit drafts in existing forms`。

---

### Task 10: 品質樣本、上線前收尾

**Files:**
- Create: `scripts/fund-ai-eval.ts`、`scripts/fund-ai-eval/cases.json`
- Modify: `scripts/import-ledger.ts`、`scripts/import/write.ts`、`scripts/import/write.test.ts`
- Create: `docs/fund-ai-cutover.md`

**Interfaces:**
- Consumes: Task 6 `runTurn`（對測試 DB）。

- [ ] **Step 1:** `cases.json`：從匯入的總表挑 30 筆（支出 15 含代墊 4、奉納 6 含多月 2、一般收入 4、轉帳 2、一句多筆 3；另 5 張發票照片由使用者提供，放在 repo 外，以路徑參數傳入），每筆記錄原文描述與期望欄位。
- [ ] **Step 2:** `scripts/fund-ai-eval.ts`：逐筆跑 `runTurn`，比對草稿欄位與期望，輸出每筆差異與總一致率、`usage` 合計成本。**執行會花 API 費用（估計 < US$1），執行前先問使用者。** 目標：欄位一致率 ≥ 90%，不一致的欄位必須在 `guessed` 中。
- [ ] **Step 3:** 匯入腳本加鎖：資料庫有 `source <> 'import'` 的交易時，`--reset` 一律拒絕（`--wipe-live-data` 不再刪交易，只刪非匯入應付）；寫失敗測試 `resetLedger refuses when live transactions exist even with wipeLiveData` → 實作 → PASS。
- [ ] **Step 4:** `docs/fund-ai-cutover.md`：切換日步驟（spec「切換日」1–4），含在正式資料庫套用 `012_ai_source.sql`、Vercel Production 已有 `ANTHROPIC_API_KEY`、Anthropic 後台每月 US$5 上限已設。
- [ ] **Step 5:** `npm test && npx tsc --noEmit && npx next build` PASS。
- [ ] **Step 6:** Commit `chore(fund-ai): eval script, importer lock, cutover runbook`。
