import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Anthropic from '@anthropic-ai/sdk';
import { runTurn } from './agent.ts';
import type { TurnInput } from './agent.ts';
import { buildSystemPrompt } from './prompt.ts';
import type { Refs } from '../fund-v2/api.ts';

const refs = {
  accounts: [
    { id: 1, name: '不凍結零用金', kind: 'main', default_storage_id: 10, active: true, sort_order: 1 },
    { id: 9, name: '舊科目', kind: 'group', default_storage_id: null, active: false, sort_order: 9 },
  ],
  storages: [{ id: 10, name: '郵局', active: true, sort_order: 1 }],
  members: [{ id: 7, nickname: '小明', real_name: '王小明', role: '巢穴人', default_last5: '', active: true, sort_order: 1, joined_at: '2026-01-01', left_at: null, exit_note: null, user_id: null }],
  handlers: [{ id: 2, name: '阿美', active: true, sort_order: 1 }],
  advancers: [{ id: 3, name: '阿傑', active: true, sort_order: 1, member_id: null }],
  tags: [{ id: 4, name: '日用', group: 'item', active: true, sort_order: 1, report_group: null }],
  templates: [{ id: 5, name: '電費', kind: 'expense', vendor: '台電', description: '電費', tags: [], storage_name: '郵局', advancer_name: null, default_amount: 1200, active: true, sort_order: 1, recurring: true, due_day: 10 }],
  settings: {},
} as unknown as Refs;

// 假 supabase：任何鏈式呼叫回自己，await 時回空資料。
const fakeSupabase = () => {
  const q: any = new Proxy({}, {
    get: (_t, prop) => (prop === 'then' ? (f: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(f) : () => q),
  });
  return { from: () => q };
};

type Block = Record<string, unknown>;
const msg = (stop_reason: string, content: Block[]) => ({
  id: 'msg', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', stop_reason, stop_sequence: null,
  content, usage: { input_tokens: 1, output_tokens: 1 },
});
const toolUse = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input });

// 假 anthropic：beta.messages.create 依序回傳預錄的 message；記錄每次呼叫參數（深拷貝）。
const fakeAnthropic = (responses: unknown[] | (() => unknown)) => {
  const calls: any[] = [];
  let n = 0;
  const client = {
    beta: { messages: { create: async (params: unknown) => {
      calls.push(structuredClone(params));
      return typeof responses === 'function' ? responses() : responses[n++];
    } } },
  };
  return { client: client as unknown as Pick<Anthropic, 'beta'>, calls };
};

const ctx = () => ({ supabase: fakeSupabase() as never, refs, today: '2026-12-09' });
const input = (o: Partial<TurnInput> = {}): TurnInput =>
  ({ history: [], text: '全聯 649 清潔用品', images: [], today: '2026-12-09', weekday: '週三', drafts: [], closedIds: [], ...o });

const entry = {
  kind: 'expense', id: 'e1', date: '2026-12-01', amount: 649, vendor: '全聯', description: '清潔用品',
  storageId: 10, advancerId: null, accountId: 1, tags: ['日用'], voucher: null, note: null, payableId: null,
  source: null, memberId: null, payerId: null, method: null, last5: null, handlerId: null,
  allocations: null, months: null, message: null, from: null, to: null, decisionRef: null, guessed: ['accountId'], notes: null,
};

test('runs tools until end_turn', async () => {
  const { client, calls } = fakeAnthropic([
    msg('tool_use', [toolUse('t1', 'find_similar', { vendor: '全聯', keyword: '', memberId: null, limit: 5 })]),
    msg('tool_use', [toolUse('t2', 'propose_entries', { entries: [entry] })]),
    msg('end_turn', [{ type: 'text', text: '已提出 1 筆' }]),
  ]);
  const r = await runTurn(client, ctx(), input());
  assert.equal(calls.length, 3);
  assert.equal(r.drafts.length, 1);
  assert.equal(r.drafts[0].id, 'e1');
  assert.equal(r.text, '已提出 1 筆');
  assert.equal(r.notice, null);
  assert.deepEqual(r.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
  const tr = r.messages[2].content as Anthropic.Beta.BetaToolResultBlockParam[];
  assert.equal(tr[0].type, 'tool_result');
  assert.equal(tr[0].tool_use_id, 't1');
});

test('passes assistant content back unchanged', async () => {
  const first = msg('tool_use', [
    { type: 'thinking', thinking: '想一下', signature: 'sig-abc' },
    { type: 'text', text: '查一下' },
    toolUse('t1', 'find_similar', { vendor: '全聯', keyword: '', memberId: null, limit: 5 }),
  ]);
  const { client, calls } = fakeAnthropic([first, msg('end_turn', [{ type: 'text', text: 'ok' }])]);
  await runTurn(client, ctx(), input());
  assert.deepEqual(calls[1].messages[1].content, first.content);
});

test('request params', async () => {
  const { client, calls } = fakeAnthropic([
    msg('tool_use', [toolUse('t1', 'query_obligations', {})]),
    msg('end_turn', [{ type: 'text', text: 'ok' }]),
  ]);
  await runTurn(client, ctx(), input());
  assert.equal(calls.length, 2);
  for (const p of calls) {
    assert.equal(p.model, 'claude-sonnet-5-5');
    assert.deepEqual(p.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(p.fallbacks, 'default');
    assert.deepEqual(p.output_config, { effort: 'medium' });
    assert.deepEqual(p.cache_control, { type: 'ephemeral' });
    assert.equal(p.max_tokens, 8000);
    assert.ok(!('thinking' in p));
    assert.ok(!('tool_choice' in p));
    assert.ok(!('temperature' in p));
    assert.ok(Array.isArray(p.tools) && p.tools.length > 0);
    assert.deepEqual(p.system, [{ type: 'text', text: buildSystemPrompt(refs) }]);
  }
});

test('stops after 8 model calls', async () => {
  let k = 0;
  const { client, calls } = fakeAnthropic(() => msg('tool_use', [toolUse(`t${k++}`, 'query_obligations', {})]));
  const r = await runTurn(client, ctx(), input());
  assert.equal(calls.length, 8);
  assert.equal(r.notice, '請把問題拆小一點');
  // 最後一則為 user(tool_result)，可直接接下一輪
  assert.equal(r.messages.at(-1)!.role, 'user');
});

test('refusal returns notice', async () => {
  const { client } = fakeAnthropic([msg('refusal', [])]);
  const r = await runTurn(client, ctx(), input());
  assert.equal(r.notice, '這則訊息無法處理，請換個說法');
});

test('max_tokens returns notice without looping', async () => {
  const { client, calls } = fakeAnthropic([msg('max_tokens', [{ type: 'text', text: '很長' }])]);
  const r = await runTurn(client, ctx(), input());
  assert.equal(calls.length, 1);
  assert.equal(r.notice, '回覆太長被截斷，請把問題拆小一點');
});

test('parallel tool_use blocks return results in one user message', async () => {
  const { client } = fakeAnthropic([
    msg('tool_use', [toolUse('a', 'query_obligations', {}), toolUse('b', 'no_such_tool', {})]),
    msg('end_turn', [{ type: 'text', text: 'ok' }]),
  ]);
  const r = await runTurn(client, ctx(), input());
  assert.deepEqual(r.messages.map((m) => m.role), ['user', 'assistant', 'user', 'assistant']);
  const tr = r.messages[2].content as Anthropic.Beta.BetaToolResultBlockParam[];
  assert.deepEqual(tr.map((b) => [b.type, b.tool_use_id, b.is_error]), [['tool_result', 'a', false], ['tool_result', 'b', true]]);
});

test('history is not modified', async () => {
  const history: Anthropic.Beta.BetaMessageParam[] = [
    { role: 'user', content: [{ type: 'text', text: '前一則' }] },
    { role: 'assistant', content: [{ type: 'text', text: '好' }] },
  ];
  const before = structuredClone(history);
  const { client } = fakeAnthropic([
    msg('tool_use', [toolUse('t1', 'query_obligations', {})]),
    msg('end_turn', [{ type: 'text', text: 'ok' }]),
  ]);
  const r = await runTurn(client, ctx(), input({ history }));
  assert.deepEqual(history, before);
  assert.deepEqual(r.messages.slice(0, 2), before);
  assert.equal(r.messages.length, 2 + 4);
});

test('user message carries images, date and current drafts', async () => {
  const { client } = fakeAnthropic([msg('end_turn', [{ type: 'text', text: 'ok' }])]);
  const d = { ...entry, voucher: '', note: '', guessed: [], notes: '' } as never;
  const r = await runTurn(client, ctx(), input({ images: [{ mediaType: 'image/jpeg', data: 'AAAA' }], drafts: [d] }));
  const c = r.messages[0].content as any[];
  assert.equal(c[0].type, 'text');
  assert.match(c[0].text, /"id":"e1"/);
  assert.deepEqual(c[1], { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } });
  assert.equal(c[2].text, '（今天：2026-12-09 週三，台北時間）\n全聯 649 清潔用品');
  assert.deepEqual(r.drafts.map((x) => x.id), ['e1']);
});

test('system prompt lists active refs and rules, no date', () => {
  const s = buildSystemPrompt(refs);
  for (const t of ['不凍結零用金', '郵局', '小明', '王小明', '阿美', '阿傑', '日用', '電費', 'find_similar', 'propose_entries', 'check_duplicates', 'guessed', '繁體中文', '借款', '去年', '新的 id', '只能在帳本修改']) {
    assert.ok(s.includes(t), t);
  }
  assert.ok(!s.includes('舊科目'));
  assert.ok(!s.includes('2026-12-09'));
});

// history 送回 API 前的不變式：沒有空的 assistant 訊息；每個 tool_use 下一則 user 訊息都有對應的 tool_result。
const assertReplayable = (ms: Anthropic.Beta.BetaMessageParam[]) => {
  ms.forEach((m, i) => {
    if (m.role !== 'assistant') return;
    assert.ok(Array.isArray(m.content) && m.content.length > 0, `assistant message ${i} is empty`);
    const ids = (m.content as any[]).filter((b) => b.type === 'tool_use').map((b) => b.id);
    if (!ids.length) return;
    const next = ms[i + 1];
    assert.ok(next && next.role === 'user', `tool_use at ${i} has no following user message`);
    const got = (next.content as any[]).filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id);
    assert.deepEqual(got, ids);
  });
};

test('refusal with empty content leaves replayable history', async () => {
  const a = fakeAnthropic([msg('refusal', [])]);
  const r1 = await runTurn(a.client, ctx(), input());
  assert.deepEqual(r1.messages.map((m) => m.role), ['user']);
  assertReplayable(r1.messages);
  const b = fakeAnthropic([msg('end_turn', [{ type: 'text', text: 'ok' }])]);
  const r2 = await runTurn(b.client, ctx(), input({ history: r1.messages, text: '換個說法' }));
  assertReplayable(b.calls[0].messages);
  assertReplayable(r2.messages);
});

test('max_tokens ending in tool_use stubs the results and leaves replayable history', async () => {
  const a = fakeAnthropic([msg('max_tokens', [{ type: 'text', text: '查' }, toolUse('t1', 'query_obligations', {})])]);
  const r1 = await runTurn(a.client, ctx(), input());
  assert.equal(r1.notice, '回覆太長被截斷，請把問題拆小一點');
  assert.deepEqual(r1.messages.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.deepEqual(r1.messages[2].content, [{ type: 'tool_result', tool_use_id: 't1', content: '未執行', is_error: true }]);
  const b = fakeAnthropic([msg('end_turn', [{ type: 'text', text: 'ok' }])]);
  const r2 = await runTurn(b.client, ctx(), input({ history: r1.messages, text: '繼續' }));
  assertReplayable(b.calls[0].messages);
  assertReplayable(r2.messages);
});

test('call cap clears text and leaves replayable history', async () => {
  let k = 0;
  const { client } = fakeAnthropic(() => msg('tool_use', [{ type: 'text', text: '再查' }, toolUse(`t${k++}`, 'query_obligations', {})]));
  const r = await runTurn(client, ctx(), input());
  assert.equal(r.text, '');
  assertReplayable(r.messages);
});

test('closedIds 傳到 propose_entries：已寫入的 id 被拒', async () => {
  const { client } = fakeAnthropic([
    msg('tool_use', [toolUse('t1', 'propose_entries', { entries: [entry] })]),
    msg('end_turn', [{ type: 'text', text: '好' }]),
  ]);
  const r = await runTurn(client, ctx(), input({ closedIds: ['e1'] }));
  assert.deepEqual(r.drafts, []);
  const tr = r.messages[2].content as Anthropic.Beta.BetaToolResultBlockParam[];
  assert.match(String(tr[0].content), /已寫入或略過/);
});

test('usage accumulator sums every model call; result shape unchanged', async () => {
  const withUsage = (stop: string, content: Block[], usage: Record<string, number | null>) => ({ ...msg(stop, content), usage });
  const { client } = fakeAnthropic([
    withUsage('tool_use', [toolUse('t1', 'find_similar', { vendor: '全聯', keyword: '', memberId: null, limit: 5 })],
      { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 3000, cache_read_input_tokens: 0 }),
    withUsage('end_turn', [{ type: 'text', text: 'ok' }], { input_tokens: 50, output_tokens: 10, cache_creation_input_tokens: null, cache_read_input_tokens: 3000 }),
  ]);
  const usage = { input_tokens: 1, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, calls: 0 };
  const r = await runTurn(client, ctx(), input(), { usage });
  assert.deepEqual(usage, { input_tokens: 151, output_tokens: 30, cache_creation_input_tokens: 3000, cache_read_input_tokens: 3000, calls: 2 });
  assert.deepEqual(Object.keys(r).sort(), ['drafts', 'messages', 'notice', 'text']);
});
