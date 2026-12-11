// 奉納涵蓋月份的檢查（首頁表單送出的月份；公開表單不送）。
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 1–12 個、不重複、格式 YYYY-MM，排序後回傳；沒給就用奉納日期所在月份；不合法回 null。 */
export const pickMonths = (given: unknown, date: string): string[] | null => {
  if (given == null) return [date.slice(0, 7)];
  if (!Array.isArray(given) || given.length < 1 || given.length > 12) return null;
  const months = [...new Set(given.map(String))].sort();
  return months.length === given.length && months.every((m) => MONTH_RE.test(m)) ? months : null;
};
