import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyWritten, mergeMoves, writeMove } from './cards.ts';
import type { MoveCardState } from './cards.ts';
import { previewMoves } from './moves.ts';
import type { InvItem, Move } from './moves.ts';

const items: InvItem[] = [{ id: 2, name: '蛋', category: '廚房', unit: '顆', stock: 3 }];
const move = (o: Partial<Move>): Move => ({ id: 'x', type: 'out', itemId: 2, newItem: null, quantity: 1, note: null, ...o });

test('after a write, the other cards preview from the new stock', () => {
  const next = applyWritten(items, 2, 1);
  assert.deepEqual(previewMoves([move({ id: 'b' })], next), [{ id: 'b', before: 1, after: 0, short: false }]);
  assert.equal(items[0].stock, 3, 'input not mutated');
});

test('a written new item joins the item list', () => {
  const next = applyWritten(items, 9, 2, { name: '咖啡膠囊', category: '廚房', unit: '盒' });
  assert.deepEqual(next.find((i) => i.id === 9), { id: 9, name: '咖啡膠囊', category: '廚房', unit: '盒', stock: 2 });
});

test('mergeMoves replaces by id but never touches written or skipped cards', () => {
  const cur = [move({ id: 'a', quantity: 1 }), move({ id: 'w', quantity: 1 }), move({ id: 's', quantity: 1 })];
  const cards: Record<string, MoveCardState> = { w: { status: 'written', stockAfter: 2 }, s: { status: 'skipped' } };
  const out = mergeMoves(cur, cards, [move({ id: 'a', quantity: 2 }), move({ id: 'w', quantity: 9 }), move({ id: 's', quantity: 9 }), move({ id: 'n' })]);
  assert.deepEqual(out.map((m) => [m.id, m.quantity]), [['a', 2], ['w', 1], ['s', 1], ['n', 1]]);
});

test('writeMove sends one move and returns its stock; rpc errors surface verbatim', async () => {
  let sent: unknown;
  const ok = { rpc: async (name: string, args: unknown) => { sent = [name, args]; return { data: [{ recordId: 5, itemId: 2, stockAfter: 2 }], error: null }; } } as any;
  const m = move({ id: 'a' });
  assert.deepEqual(await writeMove(ok, m), { itemId: 2, stockAfter: 2 });
  assert.deepEqual(sent, ['inventory_apply_moves', { p_moves: [m] }]);
  const bad = { rpc: async () => ({ data: null, error: { message: '庫存不足（現在 0）' } }) } as any;
  await assert.rejects(writeMove(bad, m), /庫存不足（現在 0）/);
});
