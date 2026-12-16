import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { accountantIds, sendToSubscription, sendToUsers, type PushMessage } from './notify.ts';

const msg: PushMessage = { title: '巢穴', body: 'b', url: '/fund-v2', tag: 't' };

// 假 admin：記下查詢與刪除
function fakeAdmin(opts: { subs?: { endpoint: string; p256dh: string; auth: string; user_id: string }[]; roles?: { user_id: string; role: string }[]; fail?: boolean } = {}) {
  const deleted: string[] = [];
  const queried: { table: string; col?: string; vals?: unknown }[] = [];
  const admin = {
    from(table: string) {
      const q: { table: string; col?: string; vals?: unknown } = { table };
      queried.push(q);
      const b = {
        select: () => b,
        eq: (c: string, v: unknown) => { if (c === 'role') q.vals = { role: v }; return b; },
        neq: (c: string, v: unknown) => { q.col = c; q.vals = { ...(q.vals as object), not: v }; return b; },
        in: (c: string, v: string[]) => {
          if (opts.fail) throw new Error('boom');
          q.col = c; q.vals = v;
          return Promise.resolve({ data: (opts.subs ?? []).filter((s) => v.includes(s.user_id)), error: null });
        },
        delete: () => ({ eq: (_c: string, v: string) => { deleted.push(v); return Promise.resolve({ error: null }); } }),
        then: (res: (v: unknown) => unknown) => res({
          data: (opts.roles ?? []).filter((r) => r.role === (q.vals as { role: string }).role && r.user_id !== (q.vals as { not: string }).not), error: null,
        }),
      };
      return b;
    },
  } as unknown as SupabaseClient;
  return { admin, deleted, queried };
}

const s = (n: number, u: string) => ({ endpoint: `https://fcm.googleapis.com/${n}`, p256dh: 'P', auth: 'A', user_id: u });

test('accountantIds：只取會計並排除送出者', async () => {
  const { admin } = fakeAdmin({ roles: [{ user_id: 'a', role: 'accountant' }, { user_id: 'b', role: 'accountant' }, { user_id: 'c', role: 'member' }] });
  assert.deepEqual(await accountantIds(admin, 'a'), ['b']);
});

test('sendToUsers：每個訂閱各送一次、內容是 JSON', async () => {
  const { admin } = fakeAdmin({ subs: [s(1, 'a'), s(2, 'a'), s(3, 'b'), s(4, 'z')] });
  const sent: [string, string][] = [];
  await sendToUsers(admin, ['a', 'b'], msg, async (sub, payload) => { sent.push([sub.endpoint, payload]); });
  assert.deepEqual(sent.map((x) => x[0]).sort(), [1, 2, 3].map((n) => `https://fcm.googleapis.com/${n}`));
  assert.deepEqual(JSON.parse(sent[0][1]), msg);
});

test('sendToUsers：同時送出，不等前一個', async () => {
  const { admin } = fakeAdmin({ subs: [s(1, 'a'), s(2, 'a')] });
  let inflight = 0, peak = 0;
  await sendToUsers(admin, ['a'], msg, async () => { peak = Math.max(peak, ++inflight); await new Promise((r) => setTimeout(r, 10)); inflight--; });
  assert.equal(peak, 2);
});

test('sendToUsers：沒有收件人就不查資料庫', async () => {
  const { admin, queried } = fakeAdmin();
  await sendToUsers(admin, [], msg, async () => { throw new Error('no'); });
  assert.equal(queried.length, 0);
});

test('404／410 刪掉該訂閱，其他失敗保留並且不記 endpoint', async () => {
  const { admin, deleted } = fakeAdmin({ subs: [s(1, 'a'), s(2, 'a'), s(3, 'a'), s(4, 'a')] });
  const logs: unknown[][] = [];
  const orig = console.error; console.error = (...a) => { logs.push(a); };
  try {
    await sendToUsers(admin, ['a'], msg, async (sub) => {
      const n = Number(sub.endpoint.split('/').pop());
      if (n === 1) throw Object.assign(new Error('gone'), { statusCode: 410 });
      if (n === 2) throw Object.assign(new Error('nf'), { statusCode: 404 });
      if (n === 3) throw Object.assign(new Error(`failed ${sub.endpoint} P A`), { statusCode: 500 });
    });
  } finally { console.error = orig; }
  assert.deepEqual(deleted.sort(), ['https://fcm.googleapis.com/1', 'https://fcm.googleapis.com/2']);
  assert.equal(logs.length, 1);
  const text = JSON.stringify(logs);
  assert.ok(!text.includes('fcm.googleapis.com') && !text.includes('"P"'));
});

test('永不丟例外：查詢失敗、sender 丟非 Error、刪除失敗', async () => {
  const orig = console.error; console.error = () => {};
  try {
    await sendToUsers(fakeAdmin({ fail: true }).admin, ['a'], msg, async () => {});
    await sendToUsers(fakeAdmin({ subs: [s(1, 'a')] }).admin, ['a'], msg, async () => { throw 'str'; });
    await sendToUsers(fakeAdmin({ subs: [s(1, 'a')] }).admin, ['a'], msg, async () => { throw null; });
    const bad = { from: () => { throw new Error('x'); } } as unknown as SupabaseClient;
    await sendToSubscription(bad, s(1, 'a'), msg, async () => { throw { statusCode: 410 }; });
    assert.deepEqual(await accountantIds(bad, 'a'), []);
  } finally { console.error = orig; }
});
