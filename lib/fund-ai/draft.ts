// AI 助理 — 草稿模型：欄位 + 參照 id，轉成現有表單會產生的寫入（只呼叫既有 builder，不重算）。
import type { IncomeSource } from '../fund.ts';
import type { NewTransaction, NewLine } from '../fund-db.ts';
import type { Refs, Snapshot } from '../fund-v2/api.ts';
import { buildExpenseWrite } from '../fund-v2/expense.ts';
import { buildIncomeWrite } from '../fund-v2/income.ts';
import { buildTransferWrite, slotsFrom } from '../fund-v2/transfer.ts';
import type { Slot } from '../fund-v2/transfer.ts';

export type DraftKind = 'expense' | 'income' | 'transfer';
export interface ExpenseDraft {
  kind: 'expense'; id: string; date: string; amount: number; vendor: string;
  description: string; storageId: number | null; advancerId: number | null; accountId: number;
  tags: string[]; voucher: string; note: string; payableId: number | null; guessed: string[]; notes: string;
}
export interface IncomeDraft {
  kind: 'income'; id: string; date: string; amount: number;
  source: Exclude<IncomeSource, 'loan'>; memberId: number | null; payerId: number | null;
  method: 'transfer' | 'cash'; last5: string; handlerId: number | null; storageId: number;
  allocations: { accountId: number; amount: number }[]; months: string[]; description: string;
  message: string; guessed: string[]; notes: string;
}
export interface TransferDraft {
  kind: 'transfer'; id: string; date: string; amount: number;
  from: { kind: 'storage' | 'account'; id: number }; to: { kind: 'storage' | 'account'; id: number };
  decisionRef: string; guessed: string[]; notes: string;
}
export type Draft = ExpenseDraft | IncomeDraft | TransferDraft;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string) => {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const slotRef = (refs: Refs, r: { kind: 'storage' | 'account'; id: number }) =>
  r.kind === 'storage' ? refs.storages.find((s) => s.id === r.id) : refs.accounts.find((a) => a.id === r.id);

export function validateDraft(d: Draft, refs: Refs, today: string): string[] {
  const errs: string[] = [];
  if (!validDate(d.date)) errs.push('date 日期格式須為 YYYY-MM-DD');
  else if (d.date > today) errs.push('date 日期不可晚於今天');
  if (!Number.isInteger(d.amount) || d.amount <= 0) errs.push('amount 金額必須是正整數');
  const need = (field: string, ok: boolean, label: string) => { if (!ok) errs.push(`${field} 找不到或已停用的${label}`); };

  if (d.kind === 'expense') {
    if (d.storageId == null && d.advancerId == null) errs.push('缺少存放或代墊人');
    if (d.storageId != null) need('storageId', !!refs.storages.find((s) => s.id === d.storageId && s.active !== false), '存放');
    if (d.advancerId != null) need('advancerId', !!refs.advancers.find((a) => a.id === d.advancerId && a.active !== false), '代墊人');
    need('accountId', !!refs.accounts.find((a) => a.id === d.accountId && a.active !== false), '科目');
  } else if (d.kind === 'income') {
    if ((d.source as string) === 'loan') errs.push('source 不支援借款');
    need('storageId', !!refs.storages.find((s) => s.id === d.storageId && s.active !== false), '存放');
    if (d.memberId != null) need('memberId', !!refs.members.find((m) => m.id === d.memberId && m.active !== false), '成員');
    if (d.payerId != null) need('payerId', !!refs.members.find((m) => m.id === d.payerId && m.active !== false), '付款人');
    if (d.handlerId != null) need('handlerId', !!refs.handlers.find((h) => h.id === d.handlerId && h.active !== false), '經手人');
    d.allocations.forEach((a, i) =>
      need(`allocations[${i}].accountId`, !!refs.accounts.find((x) => x.id === a.accountId && x.active !== false), '科目'));
    if (d.source === 'donation') {
      if (d.memberId == null) errs.push('memberId 奉納需要成員');
      if (!d.months.length) errs.push('months 奉納至少需要一個月份');
    }
  } else {
    need('from', !!slotRef(refs, d.from) && slotRef(refs, d.from)!.active !== false, '來源');
    need('to', !!slotRef(refs, d.to) && slotRef(refs, d.to)!.active !== false, '目的');
    if (d.from.kind === d.to.kind && d.from.id === d.to.id) errs.push('to 來源與目的不可相同');
  }
  return errs;
}

export function draftToWrite(d: Draft, refs: Refs, snapshot: Snapshot | null, seq?: number):
  { tx: NewTransaction; lines: NewLine[]; sub?: { table: string; row: Record<string, unknown> } } {
  const errs = validateDraft(d, refs, '9999-12-31'); // 日期上限由呼叫端以 validateDraft 檢查
  if (errs.length) throw new Error(errs.join('；'));

  if (d.kind === 'expense') {
    return buildExpenseWrite({
      amount: d.amount, vendor: d.vendor, description: d.description, date: d.date,
      storage: d.storageId != null ? refs.storages.find((s) => s.id === d.storageId) : undefined,
      advancer: d.advancerId != null ? refs.advancers.find((a) => a.id === d.advancerId) : undefined,
      accountId: d.accountId, tags: d.tags, voucher: d.voucher, note: d.note, refs, seq,
    });
  }
  if (d.kind === 'income') {
    return buildIncomeWrite({
      source: d.source, amount: d.amount, date: d.date,
      member: d.memberId != null ? refs.members.find((m) => m.id === d.memberId) : undefined,
      payer: d.payerId != null ? refs.members.find((m) => m.id === d.payerId) : undefined,
      method: d.method, last5: d.last5,
      handler: d.handlerId != null ? refs.handlers.find((h) => h.id === d.handlerId) : undefined,
      storage: refs.storages.find((s) => s.id === d.storageId)!,
      allocations: d.allocations, months: d.months, message: d.message, description: d.description, refs, seq,
    });
  }
  const slots = slotsFrom(snapshot, refs);
  const resolve = (r: { kind: 'storage' | 'account'; id: number }): Slot =>
    slots.find((s) => s.kind === r.kind && s.id === r.id) ?? {
      kind: r.kind, id: r.id, label: slotRef(refs, r)!.name, balance: 0,
      ...(r.kind === 'account' ? { accountKind: refs.accounts.find((a) => a.id === r.id)!.kind } : {}),
    };
  return buildTransferWrite(resolve(d.from), resolve(d.to), d.amount, d.date, refs, d.decisionRef, seq);
}
