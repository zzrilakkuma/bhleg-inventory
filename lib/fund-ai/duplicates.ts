// AI 助理 — 重複與應付比對（純函式；結果只作警示，不阻擋寫入）。
import type { FundTemplate } from '../fund.ts';
import type { ExpenseDraft } from './draft.ts';

export interface PastExpense { transaction_id: number; occurred_on: string; vendor: string; amount: number; voucher_no: string }
export interface OpenPayable { id: number; title: string; amount: number; template_id: number | null; vendor: string | null }

const normVoucher = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, '').toUpperCase();

function dayNumber(s: string): number {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export function findDuplicates(d: ExpenseDraft, past: PastExpense[]): { transactionId: number; reason: 'voucher' | 'vendor-amount' }[] {
  const v = normVoucher(d.voucher);
  const vendor = d.vendor.trim();
  const draftDay = dayNumber(d.date);
  const out: { transactionId: number; reason: 'voucher' | 'vendor-amount' }[] = [];
  for (const p of past) {
    if (v !== '' && normVoucher(p.voucher_no) === v) {
      out.push({ transactionId: p.transaction_id, reason: 'voucher' });
    } else if (
      vendor !== '' && p.vendor.trim() === vendor && p.amount === d.amount &&
      Math.abs(dayNumber(p.occurred_on) - draftDay) <= 3
    ) {
      out.push({ transactionId: p.transaction_id, reason: 'vendor-amount' });
    }
  }
  return out;
}

export function matchPayable(d: ExpenseDraft, open: OpenPayable[], templates: FundTemplate[]): OpenPayable | null {
  const vendor = d.vendor.trim();
  if (vendor === '') return null;
  let best: OpenPayable | null = null;
  for (const p of open) {
    let pv = (p.vendor ?? '').trim();
    if (pv === '' && p.template_id != null) pv = (templates.find((t) => t.id === p.template_id)?.vendor ?? '').trim();
    if (pv !== vendor) continue;
    if (Math.abs(p.amount - d.amount) > 0.05 * p.amount) continue;
    if (best === null || p.id < best.id) best = p;
  }
  return best;
}
