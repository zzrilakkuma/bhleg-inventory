# AI 記帳助理 切換日手冊

時機：**12 月結算完成後**。切換日之後，帳本以資料庫為準，總表 CSV 不再更新、不再整本重匯。
對應設計：`docs/superpowers/specs/2026-12-09-fund-ai-assistant-design.md`「切換日」。

## 先看：順序為什麼重要

`fund-ai-assistant` 分支含**匯入腳本的鎖**：資料庫只要有任何 `source <> 'import'` 的交易，`--reset` 一律拒絕；
`--wipe-live-data` 也不再刪交易（只刪未標 `[import]` 的應付）。
所以「最後一次整本重匯」（下面步驟 2）必須用**還沒有鎖**的匯入腳本，在**合併此分支之前**做完。

注意：`main` 上的匯入腳本**缺少**「先刪還款、請款交易」的修正（commit `acdcb6b`），正式庫有還款紀錄時
`--reset` 會被刪除保護 trigger 擋下。因此步驟 2 用此分支上鎖之前的 commit 跑（含修正、不含鎖），
不要直接在 `main` 跑：

```sh
# 在 repo 外開一個暫時的工作目錄，固定在「加鎖之前」的 commit
# <BASE>＝「chore(fund-ai): eval script, importer lock, cutover runbook」的上一個 commit（撰寫時為 38c1a41；
# 分支若被 rebase，用 git log --oneline 重新找）
git worktree add ../bhleg-cutover <BASE>
cp .env.local ../bhleg-cutover/.env.local
cd ../bhleg-cutover && npm ci
```

（如果偏好在 `main` 上跑，就先把 `acdcb6b` cherry-pick 到 `main`；兩種做法二選一。）

## 每次動正式庫前：確認 ref

```sh
node --env-file=.env.local -e "console.log(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split('.')[0].slice(0,4))"
```

必須印出 `ojdl`（正式）。印出 `yibo` 表示是測試庫，停下來檢查 env 檔。

## 步驟

### 1. 下載最新總表、dry-run

1. 從 Google 試算表下載「總表」CSV（12 月結算列之後的最終版），覆蓋
   `巢穴參考資料/巢穴共同體 公基金計畫 流水帳 - 總表.csv`（在 `../bhleg-cutover` 裡也放同一份）。
2. 在 `../bhleg-cutover`：
   ```sh
   node --experimental-strip-types --env-file=.env.local scripts/import-ledger.ts --dry-run
   ```
   要看到 `PLAN OK`、`mismatches: 0`、`missingRefs` 中沒有成員。有 mismatch 就先修總表或用 `--allow-fix`（照 2026-12-02 的判斷），不要往下做。

### 2. 備份自動應付 → `--reset --wipe-live-data` → 補回應付（同 2026-12-02）

自動應付（每月固定應付，`template_id` 不為空）沒有 `[import]` 標記也沒有建立者，`--reset` 會把它們當成匯入資料刪掉，所以要先備份。

1. 備份（Supabase SQL Editor，正式專案；或 `node --env-file=.env.local scripts/psql.cjs -c "…"`）：
   ```sql
   select json_agg(p) from (
     select title, amount, due_on, account_id, template_id, vendor, note, for_month, status
     from fund_payables where template_id is not null and status = 'open'
   ) p;
   ```
   把結果存成 repo 外的檔案（例如 `~/bhleg-backup/payables-<日期>.json`），並記下筆數。
   另外記下 `select count(*) from fund_transactions where source <> 'import';`——這些是正式庫上手動輸入的帳，
   下一步會被刪掉；確認它們都已記在總表裡（或已決定不要）。
2. 重匯（在 `../bhleg-cutover`，先再確認一次 ref 是 `ojdl`）：
   ```sh
   node --experimental-strip-types --env-file=.env.local scripts/import-ledger.ts --reset --wipe-live-data
   ```
   要看到 `IMPORT OK … rows verified, final total …`，最終值與總表最後一列「小結」相同。
3. 補回應付（只補還不存在的那幾筆；`(template_id, for_month)` 有唯一索引，重複的會略過）：
   ```sql
   insert into fund_payables (title, amount, due_on, account_id, template_id, vendor, note, for_month, status)
   select title, amount, due_on, account_id, template_id, vendor, note, for_month, status
   from json_populate_recordset(null::fund_payables, '<貼上步驟 1 的 JSON>')
   on conflict do nothing;
   select count(*) from fund_payables where template_id is not null and status = 'open';
   ```
   筆數應與備份相同。打開「應付」頁確認本月固定項目都在。
4. 收掉暫時工作目錄：`git worktree remove ../bhleg-cutover`。

### 3. 上線前檢查（合併之前）

1. **正式庫套用 `supabase/fund/012_ai_source.sql`**（交易來源加 `'ai'`；可重複執行）。先確認 ref 是 `ojdl`：
   ```sh
   node --env-file=.env.local scripts/psql.cjs -f supabase/fund/012_ai_source.sql
   ```
   （或在 Supabase SQL Editor 貼上執行。）確認：
   `select pg_get_constraintdef(oid) from pg_constraint where conname = 'fund_transactions_source_check';` 含 `'ai'`。
2. **Vercel Production 已有 `ANTHROPIC_API_KEY`**：Vercel → Project → Settings → Environment Variables，
   `ANTHROPIC_API_KEY` 勾選 Production（Preview 目前已有，供測試庫使用）。
3. **Anthropic 後台每月上限 US$5 已設**：console.anthropic.com → Settings → Limits，月上限 US$5。
4. （選做）跑一次品質樣本（見下方），一致率 ≥ 90%、未標 guessed 的不一致為 0。
5. 確認 Vercel Preview 的 Supabase 變數仍指向測試專案、Production 指向正式專案（不要互換）。

### 4. 合併、更新 CSV 快照、上線驗證

1. 合併 `fund-ai-assistant` 到 `main`（PR），Vercel 自動部署 Production。從此正式庫有 `source <> 'import'`
   的交易後，`--reset` 會被鎖擋下（exit 2）。
2. 更新 repo 內的總表快照：把步驟 1 下載的 CSV commit 進 `main`，
   commit 訊息與 `巢穴參考資料/` 旁加註「最後版本（切換日 YYYY-MM-DD），之後帳本以資料庫為準」。
3. 冒煙測試（正式網址，用會計帳號）：
   1. 開「記帳」頁的「對話」分頁，輸入一筆小額支出（例如「今天 全聯 1 元 測試」），確認出現預覽卡、欄位與推測標示正常。
   2. 寫入，確認帳本出現這筆；資料庫來源為 AI：
      `select id, title, amount, source from fund_transactions order by id desc limit 1;` 應為 `source = 'ai'`。
   3. 由會計決定：刪掉這筆（帳本刪除），或保留為真實帳。
4. 告知會計：之後一律在 app 記帳（表單或 AI 助理），總表停止更新。

## 品質樣本（eval）怎麼跑

只對**測試專案**跑，會花 Anthropic API 費用（估計 < US$1；累計超過 US$2 自動中止）。

1. 準備金鑰：`ANTHROPIC_API_KEY` 用 `export ANTHROPIC_API_KEY=…`，或加進 `.env.development.local`。
   腳本**不會**從 `.env.local`（正式）讀。
2. 先看案例（不花錢、不連線）：
   ```sh
   node --experimental-strip-types --env-file=.env.development.local scripts/fund-ai-eval.ts --list
   ```
3. 發票照片（5 張，放 repo 外）：資料夾內放照片與 `expected.json`：
   ```json
   [{ "file": "receipt1.jpg", "today": "2026-12-10", "text": "幫我記這張發票",
      "expected": [{ "kind": "expense", "date": "2026-12-08", "amount": 649, "vendor": "全聯",
                     "account": "不凍結零用金", "storage": "現金", "advancer": null }] }]
   ```
   有 sharp（目前隨 Next 安裝）時會自動縮到長邊 1568、≤ 400KB；沒有時須事先縮好成 JPEG。
   `--list --photos=<資料夾>` 會先檢查照片。
4. 執行（使用者同意花費後）：
   ```sh
   node --experimental-strip-types --env-file=.env.development.local scripts/fund-ai-eval.ts --confirm-spend [--photos=<資料夾>]
   ```
   腳本只接受 ref 開頭 `yibo` 的專案，以「測試會計」經 `login-with-name` 登入（RLS 為會計，不用 service role）。
   每筆是新對話、一次 `runTurn`；輸出每筆差異、總欄位一致率、未標 guessed 的不一致欄位數、token 與估計成本。
   通過條件：一致率 ≥ 90% 且未標 guessed 的不一致為 0（exit 0）。
5. 案例在 `scripts/fund-ai-eval/cases.json`：30 筆（支出 15 含代墊 4、奉納 6 含多月 2、一般收入 4、轉帳 2、一句多筆 3），
   期望值是匯入腳本對總表的記法，以名稱表示。測試庫已匯入同一份總表，助理可能提示「可能重複」——這是正常的，不影響比對。

## 回滾

功能是加法：

- 程式：在 GitHub revert 合併的 PR（或 `git revert -m 1 <merge commit>`），Vercel 重新部署即回到沒有 AI 助理的版本。
  已由 AI 寫入的帳是一般交易（`source = 'ai'`），留在帳本裡照常顯示、可在帳本修改或刪除。
- 資料庫：`012_ai_source.sql` 只放寬 `source` 的檢查條件，保留無害，不需要還原。
- 費用：如需立即停用，刪除 Vercel Production 的 `ANTHROPIC_API_KEY` 或在 Anthropic 後台停用金鑰；助理會回「AI 暫時無法回應」，其他功能不受影響。
- 匯入鎖不因回滾而解除的部分：revert 會一併移除鎖；但切換日之後**不要**再用 `--reset` 重匯——帳本已以資料庫為準。
