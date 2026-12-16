// 庫存 AI 的入庫／出庫草稿：檢查與預覽（純函式，伺服器與瀏覽器共用）。
import { CATEGORIES } from '../inventory.ts';

export interface InvItem { id: number; name: string; category: string; unit: string; stock: number }
export interface NewItem { name: string; category: string; unit: string }
export interface Move {
  id: string; type: 'in' | 'out'; itemId: number | null; newItem: NewItem | null; quantity: number; note: string | null;
}

export const normName = (s: string): string => s.trim().toLowerCase();
const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** 檢查一筆模型給的草稿；不會丟出例外。 */
export function validateMove(raw: unknown, items: InvItem[]): { move: Move } | { errors: string[] } {
  if (!isObj(raw)) return { errors: ['格式錯誤：每筆須為物件'] };
  const errors: string[] = [];
  const id = str(raw.id);
  if (!id) errors.push('id 不可空白');
  const type = raw.type;
  if (type !== 'in' && type !== 'out') errors.push('type 只能是 in 或 out');
  const q = raw.quantity;
  if (typeof q !== 'number' || !Number.isFinite(q) || q <= 0) errors.push('quantity 須為大於 0 的數字');

  const hasItem = raw.itemId !== null && raw.itemId !== undefined;
  const hasNew = raw.newItem !== null && raw.newItem !== undefined;
  let itemId: number | null = null;
  let newItem: NewItem | null = null;
  if (hasItem === hasNew) errors.push('itemId 與 newItem 須恰好填一個');
  else if (hasItem) {
    if (typeof raw.itemId !== 'number' || !items.some((i) => i.id === raw.itemId)) errors.push(`itemId 找不到物品：${String(raw.itemId)}`);
    else itemId = raw.itemId;
  } else if (!isObj(raw.newItem)) errors.push('newItem 格式錯誤');
  else {
    const ni = { name: str(raw.newItem.name), category: str(raw.newItem.category), unit: str(raw.newItem.unit) };
    if (type === 'out') errors.push('新物品只能入庫');
    if (!ni.name) errors.push('newItem.name 不可空白');
    if (!ni.unit) errors.push('newItem.unit 不可空白');
    if (!(CATEGORIES as readonly string[]).includes(ni.category)) errors.push(`newItem.category 只能是：${CATEGORIES.join('、')}`);
    const dup = ni.name ? items.find((i) => normName(i.name) === normName(ni.name)) : undefined;
    if (dup) errors.push(`已有同名物品（itemId ${dup.id}：${dup.name}），請改用 itemId`);
    newItem = ni;
  }
  if (errors.length) return { errors };
  const note = str(raw.note) || null;
  return { move: { id, type: type as Move['type'], itemId, newItem, quantity: q as number, note } };
}

// 小數相減會留下 1e-17 之類的誤差：預覽一律四捨五入到 6 位
const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** 數量顯示：最多兩位小數，不留多餘的 0 或小數點。 */
export const fmtQty = (n: number): string => String(Math.round(n * 100) / 100);

/** 依順序算每筆的「寫入前 → 寫入後」；同一物品的多筆會累加。 */
export function previewMoves(moves: Move[], items: InvItem[]): { id: string; before: number; after: number; short: boolean }[] {
  const stock = new Map(items.map((i) => [i.id, i.stock]));
  return moves.map((m) => {
    const before = m.itemId == null ? 0 : stock.get(m.itemId) ?? 0;
    const after = round(m.type === 'in' ? before + m.quantity : before - m.quantity);
    if (m.itemId != null) stock.set(m.itemId, after);
    return { id: m.id, before, after, short: after < 0 };
  });
}

const core = (s: string) => normName(s.replace(/[（(][^）)]*[）)]/g, ''));

/** 名稱去掉括號內容後，互相包含即算命中。 */
export function matchItems(query: string, items: InvItem[], limit = 5): InvItem[] {
  const q = core(query);
  if (!q) return [];
  return items.filter((i) => { const c = core(i.name); return !!c && (c.includes(q) || q.includes(c)); }).slice(0, limit);
}
