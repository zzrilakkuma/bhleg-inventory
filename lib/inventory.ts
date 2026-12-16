// 庫存的固定選項：新增物品頁與庫存 AI 共用；分類也寫在 supabase/inventory/001 的 inventory_apply_moves 裡，改這裡要一起改。
export const CATEGORIES = [
  '廚房',
  '沙龍（日用品）',
  '神室（信仰）',
  '藝廊（展覽）',
  '中央蘭室（成員）',
  '倉庫（maker、硬體）',
] as const;

export const COMMON_UNITS = ['瓶', '包', '罐', '個', '串', '組', 'kg', 'L'] as const;
