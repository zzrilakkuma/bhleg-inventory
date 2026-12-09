// AI 助理 — 「在表單中編輯」：把草稿轉成各表單 useState 的初值（推測標示不帶過去）。
import type { IncomeSource } from '../fund.ts';
import type { ExpenseDraft, IncomeDraft, TransferDraft } from './draft.ts';

export interface ExpenseFormState {
  amount: string; vendor: string; description: string; from: number | 'advance' | null; advancerId: number | null;
  tags: string[]; tagsTouched: boolean; voucher: string; note: string; date: string; accountId: number; more: boolean;
}
export interface IncomeFormState {
  source: IncomeSource; memberId: number | null; amount: string; method: 'transfer' | 'cash'; last5: string;
  handlerId: number | null; description: string; storageId: number | null; alloc: Record<number, string>;
  allocOpen: boolean; more: boolean; months: string[]; payerId: number | null; message: string; date: string;
}
export interface TransferFormState { fromKey: string; toKey: string; amount: string; ref: string; date: string }

const amountStr = (n: number) => (Number.isFinite(n) && n > 0 ? String(Math.round(n)) : '');

export function expenseFormState(d: ExpenseDraft): ExpenseFormState {
  return {
    amount: amountStr(d.amount), vendor: d.vendor ?? '', description: d.description ?? '',
    from: d.advancerId != null ? 'advance' : d.storageId ?? null, advancerId: d.advancerId ?? null,
    tags: [...(d.tags ?? [])], tagsTouched: true, // 草稿的標籤不被改店家時的自動猜測覆蓋
    voucher: d.voucher ?? '', note: d.note ?? '', date: d.date, accountId: d.accountId, more: true,
  };
}

export function incomeFormState(d: IncomeDraft): IncomeFormState {
  const allocations = d.allocations ?? [];
  return {
    source: d.source, memberId: d.memberId ?? null, amount: amountStr(d.amount), method: d.method,
    last5: d.last5 ?? '', handlerId: d.handlerId ?? null, description: d.description ?? '', storageId: d.storageId ?? null,
    alloc: Object.fromEntries(allocations.map((a) => [a.accountId, String(a.amount)])),
    allocOpen: allocations.length > 0, more: true,
    months: [...(d.months ?? [])], payerId: d.payerId ?? null, message: d.message ?? '', date: d.date,
  };
}

export function transferFormState(d: TransferDraft): TransferFormState {
  return {
    fromKey: `${d.from.kind}:${d.from.id}`, toKey: `${d.to.kind}:${d.to.id}`,
    amount: amountStr(d.amount), ref: d.decisionRef ?? '', date: d.date,
  };
}
