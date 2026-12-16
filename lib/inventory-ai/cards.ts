// 庫存 AI 預覽卡：狀態、寫入（一張卡一次 rpc）、寫入後更新物品清單。
import type { SupabaseClient } from '@supabase/supabase-js';
import type { InvItem, Move, NewItem } from './moves.ts';

export type MoveCardState =
  | { status: 'draft' } | { status: 'writing' } | { status: 'written'; stockAfter: number }
  | { status: 'failed'; error: string } | { status: 'skipped' }
  | { status: 'edited' }; // 按了「修改」改用表單：這張卡不能再從對話寫入，避免同一筆記兩次

const closed = (s: MoveCardState | undefined) => s?.status === 'written' || s?.status === 'skipped' || s?.status === 'edited';
export const ERR_DUP_NAME = '已有同名物品，請告訴 AI 改用那個物品';

/** 寫入一張卡；資料庫的錯誤訊息（例如「庫存不足（現在 0）」）原樣丟出。 */
export async function writeMove(supabase: Pick<SupabaseClient, 'rpc'>, m: Move): Promise<{ itemId: number; stockAfter: number }> {
  const { data, error } = await supabase.rpc('inventory_apply_moves', { p_moves: [m] });
  if (error) throw new Error(error.code === '23505' ? ERR_DUP_NAME : error.message);
  const r = (data as { itemId: number; stockAfter: number }[] | null)?.[0];
  if (!r) throw new Error('寫入失敗');
  return { itemId: Number(r.itemId), stockAfter: Number(r.stockAfter) };
}

/** 寫入成功後的物品清單（不改動傳入的陣列）；新物品加進清單。 */
export function applyWritten(items: InvItem[], itemId: number, stockAfter: number, newItem?: NewItem): InvItem[] {
  if (items.some((i) => i.id === itemId)) return items.map((i) => (i.id === itemId ? { ...i, stock: stockAfter } : i));
  return newItem ? [...items, { id: itemId, ...newItem, stock: stockAfter }] : items;
}

/** 合併伺服器回來的草稿：同 id 覆蓋；已寫入或略過的卡不再更動。 */
export function mergeMoves(cur: Move[], cards: Record<string, MoveCardState>, incoming: Move[]): Move[] {
  const out = [...cur];
  for (const m of incoming) {
    const at = out.findIndex((x) => x.id === m.id);
    if (at < 0) out.push(m);
    else if (!closed(cards[m.id])) out[at] = m;
  }
  return out;
}

/** 已寫入或略過的卡 id，送回伺服器當 closedIds。 */
export const closedIds = (cards: Record<string, MoveCardState>): string[] =>
  Object.entries(cards).filter(([, s]) => closed(s)).map(([id]) => id);
