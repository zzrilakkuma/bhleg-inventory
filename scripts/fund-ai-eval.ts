// AI 記帳助理品質樣本：逐筆把 cases.json 的原文丟給 runTurn（對測試資料庫），比對草稿欄位與匯入的實際記法。
// 會花 Anthropic API 費用（估計 < US$1；累計超過 US$2 自動中止——在每筆之間檢查，可能多超出一筆的費用）。執行前先徵得使用者同意。
//
// 用法：
//   node --experimental-strip-types --env-file=.env.development.local scripts/fund-ai-eval.ts --list [--photos=DIR]
//   node --experimental-strip-types --env-file=.env.development.local scripts/fund-ai-eval.ts --confirm-spend [--photos=DIR]
//   --list           只列出案例（照片會先壓縮檢查），不連線、不呼叫 API、不花錢。
//   --confirm-spend  真的執行（需要 ANTHROPIC_API_KEY 在環境變數中；不從 .env.local 讀）。
//   --photos=DIR     另加發票照片案例：DIR/expected.json 為 [{ "file", "today", "text"?, "expected": [...] }]，
//                    照片為 JPEG；有 sharp 時縮到長邊 1568、≤ 400KB（同 app 壓縮），沒有 sharp 時須事先縮好。
// 只連測試專案（ref 開頭 yibo），以「測試會計」經 login-with-name 登入，用 anon key + 該 session（RLS 為會計），
// 不使用 service role key。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { runTurn, type TurnUsage } from '../lib/fund-ai/agent.ts'
import { fitSize } from '../lib/fund-ai/image.ts'
import { LIMITS, taipeiNow } from '../lib/fund-ai/limits.ts'
import { getRefs } from '../lib/fund-v2/api.ts'
import { COST_CAP_USD, compareCase, costUSD, formatCase, summarize, type CaseResult, type EvalCase } from './fund-ai-eval/score.ts'

const TEST_REF_PREFIX = 'yibo'
const JPEG_QUALITIES = [85, 70, 55, 40]
const DEFAULT_PHOTO_TEXT = '幫我記這張發票'

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const flag = (name: string) => process.argv.includes(`--${name}`)
const die = (msg: string): never => {
  console.error(msg)
  process.exit(2)
}

type PhotoCase = EvalCase & { photo: string }

function loadCases(photosDir: string | undefined): EvalCase[] {
  const { cases } = JSON.parse(readFileSync(new URL('./fund-ai-eval/cases.json', import.meta.url), 'utf8')) as { cases: EvalCase[] }
  if (!photosDir) return cases
  const manifest = join(photosDir, 'expected.json')
  if (!existsSync(manifest)) die(`找不到 ${manifest}`)
  const photos = JSON.parse(readFileSync(manifest, 'utf8')) as { file: string; today: string; text?: string; expected: EvalCase['expected'] }[]
  return [...cases, ...photos.map((p, i): PhotoCase => {
    const file = join(photosDir, p.file)
    if (!existsSync(file)) die(`找不到照片 ${file}`)
    return { id: `p${String(i + 1).padStart(2, '0')}`, category: 'photo', rows: [], today: p.today, text: p.text ?? DEFAULT_PHOTO_TEXT, expected: p.expected, photo: file }
  })]
}

/** 照片 → JPEG base64；與 app 相同：長邊 ≤ 1568、≤ 400KB。沒有 sharp 時只檢查檔案本身。 */
async function loadPhoto(file: string): Promise<{ mediaType: 'image/jpeg'; data: string }> {
  const raw = readFileSync(file)
  let sharp: ((input: Buffer) => any) | null = null
  try {
    const mod = 'sharp' // 變數，避免型別檢查／打包依賴 sharp
    sharp = (await import(mod)).default
  } catch { /* 沒裝 sharp */ }
  if (sharp) {
    const meta = await sharp(raw).rotate().metadata()
    const { w, h } = fitSize(meta.width ?? 0, meta.height ?? 0)
    for (const quality of JPEG_QUALITIES) {
      const out: Buffer = await sharp(raw).rotate().resize(w, h).flatten({ background: '#ffffff' }).jpeg({ quality }).toBuffer()
      if (out.length <= LIMITS.maxImageBytes) return { mediaType: 'image/jpeg', data: out.toString('base64') }
    }
    return die(`${file}：壓縮後仍超過 ${LIMITS.maxImageBytes} bytes`)
  }
  if (raw[0] !== 0xff || raw[1] !== 0xd8) die(`${file}：不是 JPEG（沒有 sharp 時須事先轉成 JPEG）`)
  if (raw.length > LIMITS.maxImageBytes) die(`${file}：${raw.length} bytes 超過 ${LIMITS.maxImageBytes}（沒有 sharp 時須事先縮到長邊 1568、≤ 400KB）`)
  return { mediaType: 'image/jpeg', data: raw.toString('base64') }
}

async function list(cases: EvalCase[]) {
  for (const c of cases) {
    // 照片在 --list 也先壓縮一次，提早發現格式／大小問題（不呼叫 API）。
    const size = c.photo ? ` (${Math.round(Buffer.from((await loadPhoto(c.photo)).data, 'base64').length / 1000)}KB)` : ''
    console.log(`${c.id} [${c.category}] rows ${c.rows.join('+') || '-'} today ${c.today}${c.photo ? ` photo ${c.photo}${size}` : ''}`)
    console.log(`  「${c.text}」`)
    for (const e of c.expected) console.log(`  → ${JSON.stringify(e)}`)
  }
  const fields = cases.reduce((n, c) => n + c.expected.reduce((m, e) => m + Object.keys(e).length, 0), 0)
  console.log(`${cases.length} cases, ${fields} expected fields`)
}

async function signIn(): Promise<SupabaseClient> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''
  const [name, safeWord] = (process.env.TEST_LOGIN_ACCOUNTANT ?? '').split(' / ').map((s) => s.trim())
  if (!anon || !name || !safeWord) die('缺少 NEXT_PUBLIC_SUPABASE_ANON_KEY 或 TEST_LOGIN_ACCOUNTANT（"名稱 / 密碼"）')
  const supabase = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await supabase.functions.invoke('login-with-name', {
    body: { action: 'login', name, safeWord },
    headers: { Authorization: `Bearer ${anon}` },
  })
  if (error || data?.error || !data?.session) die('測試會計登入失敗')
  const { error: sessionError } = await supabase.auth.setSession({ access_token: data.session.access_token, refresh_token: data.session.refresh_token })
  if (sessionError) die('設定 session 失敗')
  const { data: isAcc } = await supabase.rpc('fund_is_accountant')
  if (isAcc !== true) die('登入的帳號不是會計')
  return supabase
}

async function main() {
  const cases = loadCases(arg('photos'))
  if (flag('list')) return list(cases)

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
  let host = ''
  try { host = new URL(url).hostname } catch { /* 空 */ }
  if (!host.startsWith(TEST_REF_PREFIX)) die(`拒絕執行：NEXT_PUBLIC_SUPABASE_URL 不是測試專案（ref 須以 ${TEST_REF_PREFIX} 開頭）。請用 --env-file=.env.development.local。`)
  if (!flag('confirm-spend')) die('這會呼叫 Anthropic API 並產生費用（估計 < US$1，上限 US$2）。確認後加 --confirm-spend。')
  if (!process.env.ANTHROPIC_API_KEY) die('缺少 ANTHROPIC_API_KEY：請 export 或加進 .env.development.local（不要從 .env.local 讀）。')

  const supabase = await signIn()
  const refs = await getRefs(supabase)
  const anthropic = new Anthropic()
  const usage: TurnUsage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, calls: 0 }
  const results: CaseResult[] = []

  for (const c of cases) {
    if (costUSD(usage) > COST_CAP_USD) {
      console.error(`ABORT：累計成本 US$${costUSD(usage).toFixed(3)} 超過上限 US$${COST_CAP_USD}，剩下 ${cases.length - results.length} 筆未跑。`)
      break
    }
    const images = c.photo ? [await loadPhoto(c.photo)] : []
    const { weekday } = taipeiNow(new Date(`${c.today}T12:00:00+08:00`))
    try {
      const r = await runTurn(anthropic, { supabase, refs, today: c.today },
        { history: [], text: c.text, images, today: c.today, weekday, drafts: [], closedIds: [] }, { usage })
      const res = compareCase(c, r.drafts, refs)
      results.push(res)
      console.log(formatCase(c, res))
      if (r.notice) console.log(`  ! notice: ${r.notice}`)
      if (!r.drafts.length) console.log(`  ! 助理回覆：${r.text.slice(0, 200)}`)
    } catch (e) {
      const res = compareCase(c, [], refs)
      results.push(res)
      console.log(formatCase(c, res))
      console.log(`  ! 錯誤：${e instanceof Error ? e.message : String(e)}`)
    }
    console.log(`  累計 US$${costUSD(usage).toFixed(3)}`)
  }

  const s = summarize(results)
  console.log('—'.repeat(40))
  console.log(`cases ${results.length}/${cases.length}，欄位一致率 ${s.pct}%（${s.ok}/${s.fields}，目標 ≥ 90%）`)
  console.log(`不一致 ${s.mismatches} 欄，其中未標 guessed ${s.unflagged} 欄（目標 0）${s.unflagged === 0 ? ' ✓' : ' ✗'}`)
  console.log(`缺草稿 ${s.missingEntries} 筆，多出草稿 ${s.extraDrafts} 筆`)
  console.log(`模型呼叫 ${usage.calls} 次；tokens 輸入 ${usage.input_tokens}、輸出 ${usage.output_tokens}、快取寫入 ${usage.cache_creation_input_tokens}、快取讀取 ${usage.cache_read_input_tokens}`)
  console.log(`估計成本 US$${costUSD(usage).toFixed(3)}（Sonnet 5.5 價目，實際以 Anthropic 後台為準）`)
  process.exit(s.pct >= 90 && s.unflagged === 0 && results.length === cases.length ? 0 : 1)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
