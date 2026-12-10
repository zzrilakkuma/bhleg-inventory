import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDrafts, nextCardState, writeDrafts, writeOneDraft } from './cards.ts';
import type { CardState, WriteDeps } from './cards.ts';
import type { Draft, ExpenseDraft } from './draft.ts';
import type { Refs } from '../fund-v2/api.ts';

const draft: CardState = { status: 'draft' };
const writing: CardState = { status: 'writing' };
const written: CardState = { status: 'written', txId: 9, warning: null };

test('nextCardState：draft → write → writing', () => {
  assert.deepEqual(nextCardState(draft, 'write'), writing);
});

test('nextCardState：writing 再收到 write 不變（防連點）', () => {
  assert.equal(nextCardState(writing, 'write'), writing);
});

test('nextCardState：writing → ok / fail', () => {
  assert.deepEqual(nextCardState(writing, 'ok', { txId: 3, warning: 'w' }), { status: 'written', txId: 3, warning: 'w' });
  assert.deepEqual(nextCardState(writing, 'ok', { txId: 3 }), { status: 'written', txId: 3, warning: null });
  assert.deepEqual(nextCardState(writing, 'fail', { error: 'boom' }), { status: 'failed', error: 'boom' });
});

test('nextCardState：written 收到任何事件都不變', () => {
  for (const ev of ['write', 'ok', 'fail', 'skip'] as const) assert.equal(nextCardState(written, ev, { txId: 1, error: 'x' }), written);
});

test('nextCardState：failed → write → writing', () => {
  assert.deepEqual(nextCardState({ status: 'failed', error: 'x' }, 'write'), writing);
});

test('nextCardState：draft／failed 可略過；略過後不能寫入', () => {
  assert.deepEqual(nextCardState(draft, 'skip'), { status: 'skipped' });
  assert.deepEqual(nextCardState({ status: 'failed', error: 'x' }, 'skip'), { status: 'skipped' });
  const sk: CardState = { status: 'skipped' };
  assert.equal(nextCardState(sk, 'write'), sk);
  assert.equal(nextCardState(writing, 'skip'), writing);
});

test('nextCardState：非 writing 狀態收到 ok／fail 不變', () => {
  assert.equal(nextCardState(draft, 'ok', { txId: 1 }), draft);
  assert.equal(nextCardState(draft, 'fail', { error: 'x' }), draft);
});

test('writeDrafts：依序寫入，失敗不影響其他筆', async () => {
  const mk = (id: string) => ({ kind: 'expense', id } as unknown as Draft);
  const log: string[] = [];
  const states: [string, CardState][] = [];
  let active = 0;
  let maxActive = 0;
  await writeDrafts(['a', 'b', 'c'], {
    getDraft: mk,
    async write(d) {
      active++; maxActive = Math.max(maxActive, active);
      log.push(`start ${d.id}`);
      await new Promise((r) => setTimeout(r, 5));
      log.push(`end ${d.id}`);
      active--;
      if (d.id === 'b') throw new Error('壞掉');
      return { txId: d.id === 'a' ? 1 : 3, warning: null };
    },
  }, (id, s) => states.push([id, s]));
  assert.equal(maxActive, 1);
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  assert.deepEqual(states, [
    ['a', { status: 'writing' }], ['a', { status: 'written', txId: 1, warning: null }],
    ['b', { status: 'writing' }], ['b', { status: 'failed', error: '壞掉' }],
    ['c', { status: 'writing' }], ['c', { status: 'written', txId: 3, warning: null }],
  ]);
});

// ── writeOneDraft：seq、來源 ai、對應應付 ──

const refs = {
  accounts: [{ id: 1, name: '不凍結零用金', kind: 'main', default_storage_id: 10, active: true, sort_order: 1 }],
  storages: [{ id: 10, name: '郵局', active: true, sort_order: 1 }],
  members: [], handlers: [], advancers: [], tags: [], templates: [], settings: {},
} as unknown as Refs;
const exp = (o: Partial<ExpenseDraft> = {}): ExpenseDraft => ({
  kind: 'expense', id: 'e1', date: '2026-12-01', amount: 649, vendor: '全聯', description: '',
  storageId: 10, advancerId: null, accountId: 1, tags: [], voucher: '', note: '', payableId: null, guessed: [], notes: '', ...o,
});
const deps = (o: Partial<WriteDeps> = {}) => {
  const calls: string[] = [];
  const d: WriteDeps = {
    refs, today: '2026-12-09',
    snapshot: async () => null,
    seqRows: async () => [{ occurred_on: '2026-12-01', seq: 2 }],
    insert: async (w) => { calls.push(`insert seq=${w.tx.seq}`); return { id: 77 }; },
    payableOpen: async (id) => { calls.push(`open? ${id}`); return true; },
    markPaid: async (id, tx) => { calls.push(`mark ${id} ${tx}`); return { ok: true }; },
    ...o,
  };
  return { d, calls };
};

test('writeOneDraft：同日最大 seq + 1，無應付時不標記', async () => {
  const { d, calls } = deps();
  assert.deepEqual(await writeOneDraft(exp(), d), { txId: 77, warning: null });
  assert.deepEqual(calls, ['insert seq=3']);
});

test('writeOneDraft：有對應應付 → 寫入前確認 open、寫入後標記', async () => {
  const { d, calls } = deps();
  assert.deepEqual(await writeOneDraft(exp({ payableId: 5 }), d), { txId: 77, warning: null });
  assert.deepEqual(calls, ['open? 5', 'insert seq=3', 'mark 5 77']);
});

test('writeOneDraft：應付已非 open → 仍寫入、不標記、提示', async () => {
  const { d, calls } = deps({ payableOpen: async () => false });
  assert.deepEqual(await writeOneDraft(exp({ payableId: 5 }), d), { txId: 77, warning: '應付已被處理，未標記' });
  assert.deepEqual(calls, ['insert seq=3']);
});

test('writeOneDraft：標記失敗 → 交易保留、warning 帶原因', async () => {
  const { d } = deps({ markPaid: async () => ({ ok: false, reason: '沒有符合的未付應付' }) });
  assert.deepEqual(await writeOneDraft(exp({ payableId: 5 }), d), { txId: 77, warning: '支出已寫入，但應付未標記：沒有符合的未付應付' });
});

test('writeOneDraft：草稿驗證失敗（未來日期）→ 不寫入、丟錯', async () => {
  const { d, calls } = deps();
  await assert.rejects(writeOneDraft(exp({ date: '2026-12-10' }), d), /晚於今天/);
  assert.deepEqual(calls, []);
});

test('writeOneDraft：標記應付丟例外 → 仍算已寫入、warning 帶原因（不會變 failed 而重寫）', async () => {
  const { d } = deps({ markPaid: async () => { throw new Error('網路斷線'); } });
  assert.deepEqual(await writeOneDraft(exp({ payableId: 5 }), d), { txId: 77, warning: '支出已寫入，但應付未標記：網路斷線' });
});

test('writeDrafts：getDraft 在輪到該筆時才讀（可讀到最新草稿）', async () => {
  const live = new Map<string, Draft>([['a', exp({ id: 'a' })], ['b', exp({ id: 'b', payableId: 5 })]]);
  const seen: (number | null)[] = [];
  await writeDrafts(['a', 'b'], {
    getDraft: (id) => live.get(id)!,
    async write(dr) {
      if (dr.id === 'a') live.set('b', exp({ id: 'b', payableId: null })); // 寫第一筆時第二筆被改
      seen.push((dr as ExpenseDraft).payableId);
      return { txId: 1, warning: null };
    },
  }, () => {});
  assert.deepEqual(seen, [null, null]);
});

test('mergeDrafts：新 id 接在後面、開著的同 id 就地替換', () => {
  const cur = [exp({ id: 'a', amount: 1 }), exp({ id: 'b', amount: 2 })];
  const r = mergeDrafts(cur, {}, [exp({ id: 'b', amount: 20 }), exp({ id: 'c', amount: 3 })]);
  assert.deepEqual(r.drafts.map((x) => [x.id, x.amount]), [['a', 1], ['b', 20], ['c', 3]]);
  assert.deepEqual(r.conflicts, []);
});

test('mergeDrafts：已寫入／略過的 id 不覆蓋，回報衝突', () => {
  const cur = [exp({ id: 'a', amount: 1, vendor: '全聯' }), exp({ id: 'b', amount: 2 })];
  const cards: Record<string, CardState> = { a: { status: 'written', txId: 9, warning: null }, b: { status: 'skipped' } };
  const r = mergeDrafts(cur, cards, [exp({ id: 'a', amount: 99 }), exp({ id: 'b', amount: 98 })]);
  assert.deepEqual(r.drafts.map((x) => x.amount), [1, 2]);
  assert.deepEqual(r.conflicts.map((x) => x.id), ['a', 'b']);
  assert.deepEqual(r.notices, ['「全聯 1」已寫入，無法再修改', '「全聯 2」已略過，無法再修改']);
});

test('mergeDrafts：失敗的卡被改過才回到待寫入', () => {
  const cur = [exp({ id: 'a' }), exp({ id: 'b' })];
  const cards: Record<string, CardState> = { a: { status: 'failed', error: 'x' }, b: { status: 'failed', error: 'y' } };
  const r = mergeDrafts(cur, cards, [exp({ id: 'a', amount: 1 }), exp({ id: 'b' })]);
  assert.deepEqual(r.cards.a, { status: 'draft' });
  assert.deepEqual(r.cards.b, { status: 'failed', error: 'y' });
});

test('nextCardState：draft／failed 收到 formSaved → written（表單已寫入，帶 txId 與提示）', () => {
  assert.deepEqual(nextCardState(draft, 'formSaved', { txId: 5 }), { status: 'written', txId: 5, warning: null });
  assert.deepEqual(nextCardState({ status: 'failed', error: 'x' }, 'formSaved', { txId: 6, warning: 'w' }),
    { status: 'written', txId: 6, warning: 'w' });
});

test('nextCardState：written／skipped／writing 收到 formSaved 不變', () => {
  assert.equal(nextCardState(written, 'formSaved', { txId: 1 }), written);
  const skipped: CardState = { status: 'skipped' };
  assert.equal(nextCardState(skipped, 'formSaved', { txId: 1 }), skipped);
  assert.equal(nextCardState(writing, 'formSaved', { txId: 1 }), writing);
});
