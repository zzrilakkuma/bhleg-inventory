// AI 助理 — 「在表單中編輯」：把草稿轉成各表單 useState 的初值（推測標示不帶過去）。
import type { IncomeSource } from '../fund.ts';
import { validDate } from './draft.ts';
import type { ExpenseDraft, IncomeDraft, TransferDraft } from './draft.ts';

export interface ExpenseFormState {
  amount: string; vendor: string; description: string; from: number | null; advance: boolean; advancerId: number | null;
  tags: string[]; tagsTouched: boolean; voucher: string; note: string; date: string; accountId: number; more: boolean;
}
export interface IncomeFormState {
  source: IncomeSource; memberId: number | null; amount: string; method: 'transfer' | 'cash'; last5: string;
  handlerId: number | null; description: string; storageId: number | null; alloc: Record<number, string>;
  allocOpen: boolean; more: boolean; months: string[]; payerId: number | null; message: string; date: string;
}
export interface TransferFormState { fromKey: string; toKey: string; amount: string; ref: string; date: string }

const amountStr = (n: number) => (Number.isFinite(n) && n > 0 ? String(Math.round(n)) : '');
/** 無效或晚於今天的日期改成今天。 */
const safeDate = (s: string, today: string) => (typeof s === 'string' && validDate(s) && s <= today ? s : today);

/**
 * ExpenseForm 實際使用的應付 id：從草稿帶入（且尚未因存檔／常用 chip 改網址而放開）時只看草稿的應付，
 * 忽略網址上殘留的 ?payable；放開後回到網址。
 */
export const effectivePayableId = (fromDraft: boolean, draftPayableId: number | null, searchPayableId: number | null) =>
  (fromDraft ? draftPayableId : searchPayableId);

export function expenseFormState(d: ExpenseDraft, today: string): ExpenseFormState {
  return {
    amount: amountStr(d.amount), vendor: d.vendor ?? '', description: d.description ?? '',
    from: d.storageId ?? null, advance: d.advancerId != null, advancerId: d.advancerId ?? null,
    tags: [...(d.tags ?? [])], tagsTouched: true, // 草稿的標籤不被改店家時的自動猜測覆蓋
    voucher: d.voucher ?? '', note: d.note ?? '', date: safeDate(d.date, today), accountId: d.accountId, more: true,
  };
}

export function incomeFormState(d: IncomeDraft, today: string): IncomeFormState {
  const allocations = d.allocations ?? [];
  return {
    source: d.source, memberId: d.memberId ?? null, amount: amountStr(d.amount), method: d.method,
    last5: d.last5 ?? '', handlerId: d.handlerId ?? null, description: d.description ?? '', storageId: d.storageId ?? null,
    alloc: Object.fromEntries(allocations.map((a) => [a.accountId, String(a.amount)])),
    allocOpen: allocations.length > 0, more: true,
    months: [...(d.months ?? [])], payerId: d.payerId ?? null, message: d.message ?? '', date: safeDate(d.date, today),
  };
}

export function transferFormState(d: TransferDraft, today: string): TransferFormState {
  return {
    fromKey: `${d.from.kind}:${d.from.id}`, toKey: `${d.to.kind}:${d.to.id}`,
    amount: amountStr(d.amount), ref: d.decisionRef ?? '', date: safeDate(d.date, today),
  };
}
