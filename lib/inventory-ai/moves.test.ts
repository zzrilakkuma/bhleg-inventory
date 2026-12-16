import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtQty, matchItems, normName, previewMoves, validateMove } from './moves.ts';
import type { InvItem, Move } from './moves.ts';

const items: InvItem[] = [
  { id: 1, name: '醬油（龜甲萬 500ml）', category: '廚房', unit: '瓶', stock: 1 },
  { id: 2, name: '蛋', category: '廚房', unit: '顆', stock: 3 },
];
const raw = (o: Record<string, unknown> = {}) => ({ id: 'm1', type: 'out', itemId: 2, newItem: null, quantity: 1, note: null, ...o });
const errs = (o: Record<string, unknown>) => {
  const r = validateMove(raw(o), items);
  return 'errors' in r ? r.errors : [];
};
const move = (o: Partial<Move>): Move => ({ id: 'x', type: 'out', itemId: 1, newItem: null, quantity: 1, note: null, ...o });

test('validateMove accepts a decimal quantity and keeps the fields', () => {
  const r = validateMove(raw({ type: 'in', quantity: 0.5, note: '  市場 ' }), items);
  assert.ok('move' in r);
  assert.deepEqual(r.move, { id: 'm1', type: 'in', itemId: 2, newItem: null, quantity: 0.5, note: '市場' });
});

test('validateMove rejects non-positive or non-number quantities', () => {
  for (const quantity of [0, -1, Number.NaN, '2', null]) assert.ok(errs({ quantity }).length > 0, String(quantity));
});

test('validateMove rejects unknown items and needs exactly one of itemId / newItem', () => {
  assert.ok(errs({ itemId: 99 }).length > 0);
  assert.ok(errs({ itemId: null, newItem: null }).length > 0);
  assert.ok(errs({ type: 'in', newItem: { name: '咖啡膠囊', category: '廚房', unit: '盒' } }).length > 0);
  assert.ok(errs({ type: 'sideways' }).length > 0);
});

test('validateMove: new items are inbound only, in a known category, with a name and unit', () => {
  const ni = (o: Record<string, unknown>, type = 'in') => errs({ type, itemId: null, newItem: { name: '咖啡膠囊', category: '廚房', unit: '盒', ...o } });
  assert.deepEqual(ni({}), []);
  assert.ok(ni({}, 'out').length > 0);
  assert.ok(ni({ category: '外太空' }).length > 0);
  assert.ok(ni({ name: '  ' }).length > 0);
  assert.ok(ni({ unit: '' }).length > 0);
});

test('validateMove: a new item may not reuse an existing name, ignoring case and spaces', () => {
  const more = [...items, { id: 3, name: 'Coffee', category: '廚房', unit: '包', stock: 0 }];
  const r = (name: string) => validateMove(raw({ type: 'in', itemId: null, newItem: { name, category: '廚房', unit: '盒' } }), more);
  assert.ok('errors' in r(' coffee '));
  assert.ok('errors' in r('蛋'));
  assert.equal(normName(' Coffee '), 'coffee');
});

test('validateMove never throws on garbage', () => {
  for (const g of [null, 1, 'x', [], { quantity: {} }]) assert.ok('errors' in validateMove(g, items));
});

test('previewMoves accumulates moves on the same item in order', () => {
  const p = previewMoves([move({ id: 'a' }), move({ id: 'b' })], items);
  assert.deepEqual(p, [
    { id: 'a', before: 1, after: 0, short: false },
    { id: 'b', before: 0, after: -1, short: true },
  ]);
});

test('previewMoves: a new item starts at 0', () => {
  const p = previewMoves([move({ id: 'n', type: 'in', itemId: null, newItem: { name: '咖啡膠囊', category: '廚房', unit: '盒' }, quantity: 2 })], items);
  assert.deepEqual(p, [{ id: 'n', before: 0, after: 2, short: false }]);
});

test('matchItems finds names by containment, ignoring brackets', () => {
  assert.deepEqual(matchItems('醬油膏', items).map((i) => i.id), [1]);
  assert.deepEqual(matchItems('龜甲萬醬油', items).map((i) => i.id), [1]);
  assert.deepEqual(matchItems('xyz', items), []);
  assert.deepEqual(matchItems('  ', items), []);
});

test('previewMoves does not report float dust as a shortage or as non-zero', () => {
  const it: InvItem[] = [{ id: 7, name: '米', category: '廚房', unit: 'kg', stock: 0.3 }];
  const p = previewMoves([move({ id: 'a', itemId: 7, quantity: 0.1 }), move({ id: 'b', itemId: 7, quantity: 0.2 })], it);
  assert.deepEqual(p[1], { id: 'b', before: 0.2, after: 0, short: false });
});

test('fmtQty shows at most two decimals without a dangling dot', () => {
  assert.deepEqual([fmtQty(3), fmtQty(0.5), fmtQty(1 / 3), fmtQty(0.001), fmtQty(2.10)], ['3', '0.5', '0.33', '0', '2.1']);
});
