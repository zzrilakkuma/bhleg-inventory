// 全站動畫參數。保持純資料（不在執行期 import framer-motion），讓 node --test 可直接載入。
// 對齊 product-design/DESIGN_DIRECTION.md › Motion：小 150ms（short3）、中 250ms（medium1）；只淡入淡出、不位移、不錯開。

export const DURATION = { fast: 0.15, base: 0.15, slow: 0.25, number: 0 } as const;

/** standard-decelerate：任何進場 */
export const EASE_OUT = [0, 0, 0, 1] as const;
/** standard-accelerate：任何退場 */
export const EASE_IN = [0.3, 0, 1, 1] as const;
/** standard：按下時的底色變化 */
export const EASE_STANDARD = [0.2, 0, 0, 1] as const;

export const SPRING_PRESS = { duration: 0.15, ease: [0.2, 0, 0, 1] } as const;

/** 按下回饋只換底色，不縮放。 */
export const TAP_SCALE = 1;

export const STAGGER_STEP = 0.03;
export const STAGGER_MAX_ITEMS = 12;

/** 第 index 個項目的進場延遲（秒）；超過 STAGGER_MAX_ITEMS 不再增加，避免長列表等太久。 */
export function staggerDelay(index: number): number {
  const i = Math.min(Math.max(index, 0), STAGGER_MAX_ITEMS);
  return Math.round(i * STAGGER_STEP * 1000) / 1000;
}
