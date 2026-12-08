// 全站動畫參數。保持純資料（不在執行期 import framer-motion），讓 node --test 可直接載入。

export const DURATION = { fast: 0.15, base: 0.2, slow: 0.25, number: 0.4 } as const;

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export const SPRING_PRESS = { type: 'spring', stiffness: 500, damping: 30 } as const;

export const TAP_SCALE = 0.97;

export const STAGGER_STEP = 0.03;
export const STAGGER_MAX_ITEMS = 12;

/** 第 index 個項目的進場延遲（秒）；超過 STAGGER_MAX_ITEMS 不再增加，避免長列表等太久。 */
export function staggerDelay(index: number): number {
  const i = Math.min(Math.max(index, 0), STAGGER_MAX_ITEMS);
  return Math.round(i * STAGGER_STEP * 1000) / 1000;
}
