// POST /api/inventory-assistant 的邏輯（與 route.ts 分開，測試不可載入 next/headers）。
// 只用 anon key + 使用者 cookie 的 client；綁定檢查與每日次數走 inventory_ai_take_quota。
import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { LIMITS, checkBody, SIZE_ERRORS, taipeiNow, ERR_TOO_LONG } from '../fund-ai/limits.ts';
import { runInventoryTurn } from './agent.ts';
import type { InvItem, Move } from './moves.ts';

export interface HandlerDeps {
  supabase: SupabaseClient;
  anthropic: Pick<Anthropic, 'beta'>;
  limiter: (userId: string) => boolean;
  now?: () => Date;
}

export const DAILY_LIMIT = 30;
export const PER_MINUTE = 6;
const json = (body: unknown, status = 200) => Response.json(body, { status });
const BAD_FORMAT = '請求格式錯誤';
const ERR_NOT_MEMBER = '請先在首頁選擇你是哪位成員';
const ERR_DAILY = `今天的 AI 次數用完了（每天 ${DAILY_LIMIT} 次），請先用表單`;
const ERR_BUDGET = 'AI 本月額度已用完，請先用表單';

export async function handle(req: Request, deps: HandlerDeps): Promise<Response> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > LIMITS.maxBodyBytes) return json({ error: ERR_TOO_LONG }, 413);
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > LIMITS.maxBodyBytes) return json({ error: ERR_TOO_LONG }, 413);
  let body: any;
  try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return json({ error: BAD_FORMAT }, 400); }
  const sizeErr = checkBody(body, bytes.byteLength);
  if (sizeErr && SIZE_ERRORS.includes(sizeErr)) return json({ error: sizeErr }, 413);
  const shapeOk = body && typeof body === 'object' && !Array.isArray(body)
    && (body.text === undefined || typeof body.text === 'string')
    && Array.isArray(body.history ?? []) && Array.isArray(body.moves ?? []) && Array.isArray(body.images ?? [])
    && Array.isArray(body.closedIds ?? []) && (body.closedIds ?? []).every((x: unknown) => typeof x === 'string')
    && (body.images ?? []).every((i: any) => i && i.mediaType === 'image/jpeg' && typeof i.data === 'string');
  if (!shapeOk) return json({ error: BAD_FORMAT }, 400);
  if (sizeErr) return json({ error: sizeErr }, 400);

  const { data: u } = await deps.supabase.auth.getUser();
  const userId = u?.user?.id;
  if (!userId) return json({ error: '請重新登入' }, 401);
  if (!deps.limiter(userId)) return json({ error: '太頻繁了，請稍等一分鐘' }, 429);

  const { today, weekday } = taipeiNow((deps.now ?? (() => new Date()))());
  const { data: quota, error: qErr } = await deps.supabase.rpc('inventory_ai_take_quota', { p_day: today, p_limit: DAILY_LIMIT });
  if (qErr) {
    console.error('inventory-assistant quota failed:', qErr.code ?? '', qErr.message?.slice(0, 200) ?? '');
    return json({ error: 'AI 暫時無法回應，請稍後再試' }, 502);
  }
  if (quota !== 'ok' && quota !== 'daily_limit') return json({ error: ERR_NOT_MEMBER }, 403);
  if (quota === 'daily_limit') return json({ error: ERR_DAILY }, 429);

  try {
    const { data, error } = await deps.supabase.from('items').select('id, name, category, unit, stock').order('id');
    if (error) throw new Error(error.message);
    const items = ((data ?? []) as InvItem[]).map((i) => ({ ...i, stock: Number(i.stock) }));
    const result = await runInventoryTurn(deps.anthropic, { items }, {
      history: body.history ?? [], text: body.text ?? '', images: body.images ?? [], moves: (body.moves ?? []) as Move[],
      closedIds: body.closedIds ?? [], today, weekday,
    });
    const used = new Set(result.moves.map((m) => m.itemId));
    return json({ ...result, items: items.filter((i) => used.has(i.id)) });
  } catch (e) {
    // Anthropic 的錯誤訊息與 request id 不含金鑰或庫存內容，印出來才查得到真正原因
    const detail = e instanceof Anthropic.APIError ? ` ${e.requestID ?? ''} ${e.message.slice(0, 300)}` : '';
    console.error('inventory-assistant failed:', e instanceof Error ? `${e.name} ${(e as { status?: number }).status ?? ''}${detail}` : 'unknown');
    if (e instanceof Anthropic.APIError && /usage limit|credit balance/i.test(e.message)) return json({ error: ERR_BUDGET }, 502);
    if (e instanceof Anthropic.APIError && e.status === 400) return json({ error: '對話內容有問題，請開新對話' }, 502);
    return json({ error: 'AI 暫時無法回應，請稍後再試' }, 502);
  }
}
