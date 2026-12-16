// 庫存 AI — 工具定義與執行。find_items 唯讀；propose_moves 只檢查並暫存草稿，不寫入資料庫。
import type Anthropic from '@anthropic-ai/sdk';
import { matchItems, previewMoves, validateMove } from './moves.ts';
import type { InvItem, Move } from './moves.ts';

export interface ToolCtx { items: InvItem[]; moves: Map<string, Move>; closedIds: Set<string> }
type Result = { content: string; isError: boolean };

export const ERR_CLOSED_ID = '這張卡已寫入或略過，請用新的 id';
const MAX_MOVES = 30;

const S = (nullable = false) => ({ type: nullable ? ['string', 'null'] : 'string' });

export const TOOL_DEFS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'find_items', strict: true,
    description: '用名稱找物品清單裡相近的物品（去掉括號內容後互相包含），回傳 id、名稱、分類、單位、庫存。提議新物品之前一定先查。',
    input_schema: { type: 'object', properties: { query: S() }, required: ['query'], additionalProperties: false },
  },
  {
    // 不開 strict：多個可為 null 的欄位；每筆都經 validateMove 檢查，不合格只會進 rejected。
    name: 'propose_moves', strict: false,
    description: '提出一筆或多筆入庫／出庫草稿，只檢查並暫存，不會寫入；使用者按「寫入」才寫。回傳 accepted、rejected（含錯誤，請修正後用同一個 id 重新提交）與 warnings（例如庫存不足）。',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['moves'],
      properties: {
        moves: {
          type: 'array',
          items: {
            type: 'object', additionalProperties: false,
            required: ['id', 'type', 'itemId', 'newItem', 'quantity', 'note'],
            properties: {
              id: { type: 'string', description: '草稿代號；同代號再次提交＝修改該草稿' },
              type: { type: 'string', enum: ['in', 'out'], description: 'in＝入庫（買了、收到），out＝出庫（拿走、用掉）' },
              itemId: { type: ['integer', 'null'], description: '既有物品的 id；新物品填 null' },
              newItem: {
                type: ['object', 'null'], additionalProperties: false, required: ['name', 'category', 'unit'],
                description: '只有清單裡確定沒有、且使用者確認是新東西時才填；只能入庫',
                properties: { name: { type: 'string' }, category: { type: 'string', description: '只能是系統提示列出的分類之一' }, unit: { type: 'string' } },
              },
              quantity: { type: 'number', description: '大於 0，可以是小數' },
              note: S(true),
            },
          },
        },
      },
    } as Anthropic.Beta.BetaTool.InputSchema,
  },
];

const ok = (v: unknown): Result => ({ content: JSON.stringify(v), isError: false });
const bad = (msg: string): Result => ({ content: JSON.stringify({ error: msg }), isError: true });
const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

function proposeMoves(input: Record<string, any>, c: ToolCtx): Result {
  if (!Array.isArray(input.moves)) return bad('moves 須為陣列');
  if (input.moves.length > MAX_MOVES) return bad(`一次最多 ${MAX_MOVES} 筆`);
  const accepted: string[] = [];
  const rejected: { id: string | null; errors: string[] }[] = [];
  for (const raw of input.moves) {
    const id = isObj(raw) && typeof raw.id === 'string' ? raw.id : null;
    if (id !== null && c.closedIds.has(id)) { rejected.push({ id, errors: [ERR_CLOSED_ID] }); continue; }
    const r = validateMove(raw, c.items);
    if ('errors' in r) rejected.push({ id, errors: r.errors });
    else { c.moves.set(r.move.id, r.move); accepted.push(r.move.id); }
  }
  const warnings = previewMoves([...c.moves.values()], c.items)
    .filter((p) => p.short && accepted.includes(p.id))
    .map((p) => ({ id: p.id, warning: `庫存不足（現在 ${p.before}）` }));
  return ok({ accepted, rejected, warnings });
}

export async function runTool(name: string, input: unknown, c: ToolCtx): Promise<Result> {
  const i = isObj(input) ? input : {};
  if (name === 'find_items') {
    const q = typeof i.query === 'string' ? i.query : '';
    return ok({ items: matchItems(q, c.items) });
  }
  if (name === 'propose_moves') return proposeMoves(i, c);
  return bad(`未知的工具：${name}`);
}
