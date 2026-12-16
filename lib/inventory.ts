// 庫存的固定選項：新增物品頁與庫存 AI 共用；分類也寫在 supabase/inventory/001 的 inventory_apply_moves 裡，改這裡要一起改。
export const CATEGORIES = [
  '廚房',
  '沙龍（日用品）',
  '神室（信仰）',
  '藝廊（展覽）',
  '中央蘭室（成員）',
  '倉庫（maker、硬體）',
] as const;

/** 新增物品失敗的提示：同名（唯一索引 23505）要說清楚，否則重試永遠不會成功。 */
export function itemSaveErrorText(err: unknown): string {
  const code = typeof err === 'object' && err !== null && 'code' in err ? (err as { code?: unknown }).code : undefined;
  return code === '23505' ? '已有同名物品，請直接選那個物品' : '新增物品失敗，請稍後再試';
}

export const COMMON_UNITS = ['瓶', '包', '罐', '個', '串', '組', 'kg', 'L'] as const;
