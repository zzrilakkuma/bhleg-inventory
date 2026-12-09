import { test } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { handle } from './handler.ts';

const fakeSupabase = (opts: { user?: boolean; accountant?: boolean | 'error' } = {}) => {
  const { user = true, accountant = true } = opts;
  const q: any = new Proxy({}, {
    get: (_t, prop) => (prop === 'then' ? (f: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(f) : () => q),
  });
  return {
    auth: { getUser: async () => ({ data: { user: user ? { id: 'u1' } : null }, error: null }) },
    rpc: async (name: string) => {
      assert.equal(name, 'fund_is_accountant');
      return accountant === 'error' ? { data: null, error: { message: 'x' } } : { data: accountant, error: null };
    },
    from: () => q,
  } as any;
};

const req = (body: unknown, raw?: string) =>
  new Request('http://x/api/fund-assistant', { method: 'POST', body: raw ?? JSON.stringify(body) });
const goodBody = { history: [], text: '午餐 100', images: [], drafts: [], closedIds: [] };
const mkAnthropic = (create: () => Promise<unknown>) => ({ beta: { messages: { create } } }) as any;
const okMsg = async () => ({ content: [{ type: 'text', text: '好' }], stop_reason: 'end_turn' });
const deps = (o: Record<string, unknown> = {}) => ({
  supabase: fakeSupabase(), anthropic: mkAnthropic(okMsg), limiter: () => true, now: () => new Date('2026-12-09T04:00:00Z'), ...o,
}) as any;

test('無 user → 401', async () => {
  const res = await handle(req(goodBody), deps({ supabase: fakeSupabase({ user: false }) }));
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: '請重新登入' });
});
test('非會計 → 403；rpc 錯誤也 403', async () => {
  for (const accountant of [false, 'error'] as const) {
    const res = await handle(req(goodBody), deps({ supabase: fakeSupabase({ accountant }) }));
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: '只有會計可以使用' });
  }
});
test('超過頻率 → 429', async () => {
  const res = await handle(req(goodBody), deps({ limiter: () => false }));
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: '太頻繁了，請稍等一分鐘' });
});
test('body 太大 → 413；錯誤格式 → 400；缺文字 → 400；非 jpeg → 400', async () => {
  const big = await handle(req(goodBody, JSON.stringify({ ...goodBody, text: 'a'.repeat(3_600_000) })), deps());
  assert.equal(big.status, 413);
  assert.deepEqual(await big.json(), { error: '對話太長，請開新對話' });
  assert.equal((await handle(req(null, '{oops'), deps())).status, 400);
  assert.equal((await handle(req({ ...goodBody, history: 'x' }), deps())).status, 400);
  assert.equal((await handle(req({ ...goodBody, text: '' }), deps())).status, 400);
  assert.equal((await handle(req({ ...goodBody, images: [{ mediaType: 'image/png', data: 'AA' }] }), deps())).status, 400);
  const four = Array.from({ length: 4 }, () => ({ mediaType: 'image/jpeg', data: 'AA' }));
  assert.equal((await handle(req({ ...goodBody, images: four }), deps())).status, 413);
});
test('Anthropic.APIError → 502；其他錯誤也 502', async () => {
  const origErr = console.error; console.error = () => {};
  try {
    const apiErr = new Anthropic.APIError(500, { error: 'x' }, 'boom', new Headers());
    for (const e of [apiErr, new Error('no key')]) {
      const res = await handle(req(goodBody), deps({ anthropic: mkAnthropic(async () => { throw e; }) }));
      assert.equal(res.status, 502);
      assert.deepEqual(await res.json(), { error: 'AI 暫時無法回應，請稍後再試' });
    }
  } finally { console.error = origErr; }
});
test('Anthropic 400 → 502 並請開新對話', async () => {
  const origErr = console.error; console.error = () => {};
  try {
    const e = new Anthropic.APIError(400, { error: 'x' }, 'bad', new Headers());
    const res = await handle(req(goodBody), deps({ anthropic: mkAnthropic(async () => { throw e; }) }));
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: '對話內容有問題，請開新對話' });
  } finally { console.error = origErr; }
});
test('正常 → 200 且呼叫模型一次', async () => {
  let calls = 0;
  const res = await handle(req(goodBody), deps({ anthropic: mkAnthropic(async () => { calls++; return okMsg(); }) }));
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.text, '好');
  assert.ok(Array.isArray(j.messages) && Array.isArray(j.drafts) && 'notice' in j);
  assert.equal(calls, 1);
});

test('大小檢查先於驗證：超大合法 JSON + 無 user → 413，且未呼叫 getUser', async () => {
  let called = 0;
  const sb = fakeSupabase({ user: false });
  sb.auth.getUser = async () => { called++; return { data: { user: null }, error: null }; };
  const res = await handle(req({ ...goodBody, text: 'a'.repeat(3_600_000) }), deps({ supabase: sb }));
  assert.equal(res.status, 413);
  assert.equal(called, 0);
});
test('Content-Length 超過上限 → 413，不讀 body', async () => {
  const r = new Request('http://x/api/fund-assistant', { method: 'POST', body: '{}', headers: { 'content-length': '3600000' } });
  assert.equal((await handle(r, deps())).status, 413);
});
test('limiter：401/403 不呼叫，成功時以 user id 呼叫', async () => {
  const seen: string[] = [];
  const limiter = (id: string) => { seen.push(id); return true; };
  await handle(req(goodBody), deps({ limiter, supabase: fakeSupabase({ user: false }) }));
  await handle(req(goodBody), deps({ limiter, supabase: fakeSupabase({ accountant: false }) }));
  assert.deepEqual(seen, []);
  assert.equal((await handle(req(goodBody), deps({ limiter }))).status, 200);
  assert.deepEqual(seen, ['u1']);
});

test('closedIds 不是字串陣列 → 400', async () => {
  for (const closedIds of ['x', [1], [null]]) {
    const res = await handle(req({ ...goodBody, closedIds }), deps());
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: '請求格式錯誤' });
  }
});
