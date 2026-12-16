import { test } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { handle } from './handler.ts';

const ITEMS = [{ id: 2, name: '蛋', category: '廚房', unit: '顆', stock: 3 }];
const fakeSupabase = (opts: { user?: boolean; quota?: string | 'error'; calls?: string[] } = {}) => {
  const { user = true, quota = 'ok', calls = [] } = opts;
  const q: any = new Proxy({}, {
    get: (_t, prop) => (prop === 'then' ? (f: (v: unknown) => unknown) => Promise.resolve({ data: ITEMS, error: null }).then(f) : () => q),
  });
  return {
    auth: { getUser: async () => ({ data: { user: user ? { id: 'u1' } : null }, error: null }) },
    rpc: async (name: string, args: unknown) => {
      calls.push(`rpc:${name}:${JSON.stringify(args)}`);
      return quota === 'error' ? { data: null, error: { message: 'x' } } : { data: quota, error: null };
    },
    from: () => q,
  } as any;
};
const req = (body: unknown) => new Request('http://x/api/inventory-assistant', { method: 'POST', body: JSON.stringify(body) });
const goodBody = { history: [], text: '拿走 1 顆蛋', images: [], moves: [], closedIds: [] };
const mkAnthropic = (create: () => Promise<unknown>) => ({ beta: { messages: { create } } }) as any;
const okMsg = async () => ({ content: [{ type: 'text', text: '好' }], stop_reason: 'end_turn' });
const deps = (o: Record<string, unknown> = {}) => ({
  supabase: fakeSupabase(), anthropic: mkAnthropic(okMsg), limiter: () => true, now: () => new Date('2026-12-09T04:00:00Z'), ...o,
}) as any;
const apiErr = (status: number, message: string) =>
  new Anthropic.APIError(status, { type: 'error', error: { type: 'invalid_request_error', message } }, undefined, new Headers());
const quiet = async (f: () => Promise<void>) => { const e = console.error; console.error = () => {}; try { await f(); } finally { console.error = e; } };

test('no user → 401', async () => {
  const res = await handle(req(goodBody), deps({ supabase: fakeSupabase({ user: false }) }));
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: '請重新登入' });
});

test('not a claimed member → 403', async () => {
  const res = await handle(req(goodBody), deps({ supabase: fakeSupabase({ quota: 'not_member' }) }));
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: '請先在首頁選擇你是哪位成員' });
});

test('quota rpc error → 502 generic, not a misleading 403', async () => {
  await quiet(async () => {
    const res = await handle(req(goodBody), deps({ supabase: fakeSupabase({ quota: 'error' }) }));
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: 'AI 暫時無法回應，請稍後再試' });
  });
});

test('per-minute and daily limits → 429 with their own text', async () => {
  const m = await handle(req(goodBody), deps({ limiter: () => false }));
  assert.equal(m.status, 429);
  assert.deepEqual(await m.json(), { error: '太頻繁了，請稍等一分鐘' });
  const d = await handle(req(goodBody), deps({ supabase: fakeSupabase({ quota: 'daily_limit' }) }));
  assert.equal(d.status, 429);
  assert.deepEqual(await d.json(), { error: '今天的 AI 次數用完了（每天 30 次），請先用表單' });
});

test('quota is taken with the Taipei day and limit 30, before the model is called', async () => {
  const calls: string[] = [];
  const anthropic = mkAnthropic(async () => { calls.push('model'); return okMsg(); });
  const res = await handle(req(goodBody), deps({ supabase: fakeSupabase({ calls }), anthropic, now: () => new Date('2026-12-09T17:00:00Z') }));
  assert.equal(res.status, 200);
  assert.deepEqual(calls, ['rpc:inventory_ai_take_quota:{"p_day":"2026-12-10","p_limit":30}', 'model']);
});

test('Anthropic errors map to budget, broken-conversation, and generic texts', async () => {
  await quiet(async () => {
    const cases: [Error, string][] = [
      [apiErr(400, 'You have reached your specified API usage limits.'), 'AI 本月額度已用完，請先用表單'],
      [apiErr(400, 'Your credit balance is too low to access the Anthropic API.'), 'AI 本月額度已用完，請先用表單'],
      [apiErr(400, 'tools.0.custom: Invalid schema'), '對話內容有問題，請開新對話'],
      [apiErr(500, 'Internal server error'), 'AI 暫時無法回應，請稍後再試'],
      [new Error('no key'), 'AI 暫時無法回應，請稍後再試'],
    ];
    for (const [e, text] of cases) {
      const res = await handle(req(goodBody), deps({ anthropic: mkAnthropic(async () => { throw e; }) }));
      assert.equal(res.status, 502);
      assert.deepEqual(await res.json(), { error: text });
    }
  });
});

test('bad shape → 400', async () => {
  for (const b of [{ ...goodBody, moves: 'x' }, { ...goodBody, closedIds: [1] }, { ...goodBody, text: '' }]) {
    assert.equal((await handle(req(b), deps())).status, 400);
  }
});

test('success → 200 with moves and the items they use', async () => {
  let n = 0;
  const anthropic = mkAnthropic(async () => (++n === 1
    ? { content: [{ type: 'tool_use', id: 't1', name: 'propose_moves', input: { moves: [{ id: 'a', type: 'out', itemId: 2, newItem: null, quantity: 1, note: null }] } }], stop_reason: 'tool_use' }
    : okMsg()));
  const res = await handle(req(goodBody), deps({ anthropic }));
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.text, '好');
  assert.deepEqual(j.moves.map((m: { id: string }) => m.id), ['a']);
  assert.deepEqual(j.items, ITEMS);
  assert.ok(Array.isArray(j.messages) && 'notice' in j);
});
