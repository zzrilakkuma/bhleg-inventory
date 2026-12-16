import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOL_DEFS, runTool, ERR_CLOSED_ID } from './tools.ts';
import type { InvItem, Move } from './moves.ts';

const items: InvItem[] = [
  { id: 1, name: '醬油（龜甲萬 500ml）', category: '廚房', unit: '瓶', stock: 1 },
  { id: 2, name: '蛋', category: '廚房', unit: '顆', stock: 3 },
];
const ctx = (closed: string[] = []) => ({ items, moves: new Map<string, Move>(), closedIds: new Set(closed) });
const mv = (id: string, o: Record<string, unknown> = {}) => ({ id, type: 'out', itemId: 2, newItem: null, quantity: 1, note: null, ...o });

test('TOOL_DEFS: find_items is strict, propose_moves is not', () => {
  assert.deepEqual(TOOL_DEFS.map((t) => [t.name, t.strict]), [['find_items', true], ['propose_moves', false]]);
});

test('strict tools: under 16 union params and no enum beside a type array', () => {
  let unions = 0;
  const walk = (n: any): void => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n.type) || 'anyOf' in n) unions++;
    if (Array.isArray(n.enum)) assert.ok(typeof n.type === 'string', `enum with type ${JSON.stringify(n.type)}`);
    Object.values(n).forEach(walk);
  };
  TOOL_DEFS.filter((t) => t.strict).forEach((t) => walk(t.input_schema));
  assert.ok(unions <= 16);
});

test('find_items returns matches with stock', async () => {
  const r = JSON.parse((await runTool('find_items', { query: '醬油膏' }, ctx())).content);
  assert.deepEqual(r.items, [{ id: 1, name: '醬油（龜甲萬 500ml）', category: '廚房', unit: '瓶', stock: 1 }]);
});

test('propose_moves accepts valid moves into ctx and rejects bad ones with errors', async () => {
  const c = ctx();
  const r = await runTool('propose_moves', { moves: [mv('a'), mv('b', { itemId: 99 })] }, c);
  const j = JSON.parse(r.content);
  assert.deepEqual(j.accepted, ['a']);
  assert.equal(j.rejected[0].id, 'b');
  assert.ok(j.rejected[0].errors.length > 0);
  assert.deepEqual([...c.moves.keys()], ['a']);
});

test('propose_moves reports a shortage across the batch', async () => {
  const c = ctx();
  const j = JSON.parse((await runTool('propose_moves', { moves: [mv('a', { itemId: 1 }), mv('b', { itemId: 1 })] }, c)).content);
  assert.deepEqual(j.accepted, ['a', 'b']);
  assert.deepEqual(j.warnings, [{ id: 'b', warning: '庫存不足（現在 0）' }]);
});

test('propose_moves rejects closed ids, non-arrays, and more than 30 moves without throwing', async () => {
  const closed = JSON.parse((await runTool('propose_moves', { moves: [mv('done')] }, ctx(['done']))).content);
  assert.deepEqual(closed.rejected, [{ id: 'done', errors: [ERR_CLOSED_ID] }]);
  assert.equal((await runTool('propose_moves', { moves: 'x' }, ctx())).isError, true);
  assert.equal((await runTool('propose_moves', null, ctx())).isError, true);
  const many = Array.from({ length: 31 }, (_, i) => mv(`m${i}`));
  assert.equal((await runTool('propose_moves', { moves: many }, ctx())).isError, true);
  assert.equal((await runTool('nope', {}, ctx())).isError, true);
});
