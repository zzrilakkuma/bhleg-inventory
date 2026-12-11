// POST /api/fund-assistant 的邏輯；與 route.ts 分開，因為 Next route 檔不能有額外 export，
// 且測試不可載入 next/headers。只用 anon key + 使用者 cookie 的 client，不用 service role。
import Anthropic from '@anthropic-ai/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getRefs } from '../fund-v2/api.ts';
import { runTurn } from './agent.ts';
import type { TurnInput } from './agent.ts';
import { LIMITS, checkBody, SIZE_ERRORS, taipeiNow, ERR_TOO_LONG } from './limits.ts';

export interface HandlerDeps {
  supabase: SupabaseClient;
  anthropic: Pick<Anthropic, 'beta'>;
  limiter: (userId: string) => boolean;
  now?: () => Date;
}

const json = (body: unknown, status = 200) => Response.json(body, { status });
const BAD_FORMAT = '請求格式錯誤';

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
    && Array.isArray(body.history ?? []) && Array.isArray(body.drafts ?? []) && Array.isArray(body.images ?? [])
    && Array.isArray(body.closedIds ?? []) && (body.closedIds ?? []).every((x: unknown) => typeof x === 'string')
    && (body.images ?? []).every((i: any) => i && i.mediaType === 'image/jpeg' && typeof i.data === 'string');
  if (!shapeOk) return json({ error: BAD_FORMAT }, 400);
  if (sizeErr) return json({ error: sizeErr }, 400);

  const { data: u } = await deps.supabase.auth.getUser();
  const userId = u?.user?.id;
  if (!userId) return json({ error: '請重新登入' }, 401);

  const { data: isAcc, error: accErr } = await deps.supabase.rpc('fund_is_accountant');
  if (accErr || isAcc !== true) return json({ error: '只有會計可以使用' }, 403);

  if (!deps.limiter(userId)) return json({ error: '太頻繁了，請稍等一分鐘' }, 429);

  try {
    const refs = await getRefs(deps.supabase);
    const { today, weekday } = taipeiNow((deps.now ?? (() => new Date()))());
    const input: TurnInput = {
      history: body.history ?? [], text: body.text ?? '', images: body.images ?? [], drafts: body.drafts ?? [], closedIds: body.closedIds ?? [], today, weekday,
    };
    const result = await runTurn(deps.anthropic, { supabase: deps.supabase, refs, today }, input);
    return json(result);
  } catch (e) {
    // Anthropic 的錯誤訊息與 request id 不含金鑰或帳本內容，印出來才查得到 400 的真正原因
    const detail = e instanceof Anthropic.APIError ? ` ${e.requestID ?? ''} ${e.message.slice(0, 300)}` : '';
    console.error('fund-assistant failed:', e instanceof Error ? `${e.name} ${(e as { status?: number }).status ?? ''}${detail}` : 'unknown');
    // 400：送出的對話本身有問題（例如歷史訊息格式壞掉），重試無用，請使用者開新對話
    if (e instanceof Anthropic.APIError && e.status === 400) return json({ error: '對話內容有問題，請開新對話' }, 502);
    return json({ error: 'AI 暫時無法回應，請稍後再試' }, 502);
  }
}
