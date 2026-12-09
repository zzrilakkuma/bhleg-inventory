// AI 助理 — 草稿模型：欄位 + 參照 id，轉成現有表單會產生的寫入（只呼叫既有 builder，不重算）。
import type { IncomeSource } from '../fund.ts';
import type { NewTransaction, NewLine } from '../fund-db.ts';
import type { Refs, Snapshot } from '../fund-v2/api.ts';
import { buildExpenseWrite } from '../fund-v2/expense.ts';
import { buildIncomeWrite } from '../fund-v2/income.ts';
import { buildTransferWrite, slotsFrom, validateTransfer } from '../fund-v2/transfer.ts';
import type { Slot } from '../fund-v2/transfer.ts';

export const INCOME_SOURCES: Exclude<IncomeSource, 'loan'>[] =
  ['donation', 'salon', 'event', 'kitchen', 'reinject', 'refund', 'interest', 'inkind', 'other'];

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
export const validDate = (s: string) => {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const slotRef = (refs: Refs, r: { kind: 'storage' | 'account'; id: number }) =>
  r.kind === 'storage' ? refs.storages.find((s) => s.id === r.id) : refs.accounts.find((a) => a.id === r.id);

export function validateDraft(d: Draft, refs: Refs, today: string, snapshot?: Snapshot | null): string[] {
  const errs: string[] = [];
  try {
    if (!d || typeof d !== 'object') return ['未知的種類'];
    if (d.kind !== 'expense' && d.kind !== 'income' && d.kind !== 'transfer') return ['未知的種類'];
    if (typeof d.date !== 'string' || !validDate(d.date)) errs.push('date 日期格式須為 YYYY-MM-DD');
    else if (d.date > today) errs.push('date 日期不可晚於今天');
    if (!Number.isInteger(d.amount) || d.amount <= 0) errs.push('amount 金額必須是正整數');
    const need = (field: string, ok: boolean, label: string) => { if (!ok) errs.push(`${field} 找不到或已停用的${label}`); };
    const isObj = (x: unknown) => !!x && typeof x === 'object';

    if (d.kind === 'expense') {
      if (d.storageId == null && d.advancerId == null) errs.push('缺少存放或代墊人');
      if (d.storageId != null) need('storageId', !!refs.storages.find((s) => s.id === d.storageId && s.active !== false), '存放');
      if (d.advancerId != null) need('advancerId', !!refs.advancers.find((a) => a.id === d.advancerId && a.active !== false), '代墊人');
      need('accountId', !!refs.accounts.find((a) => a.id === d.accountId && a.active !== false), '科目');
      if (d.tags != null && !Array.isArray(d.tags)) errs.push('tags 須為陣列');
    } else if (d.kind === 'income') {
      if ((d.source as string) === 'loan') errs.push('source 不支援借款');
      else if (!INCOME_SOURCES.includes(d.source)) errs.push('source：不支援的收入來源');
      need('storageId', !!refs.storages.find((s) => s.id === d.storageId && s.active !== false), '存放');
      if (d.memberId != null) need('memberId', !!refs.members.find((m) => m.id === d.memberId && m.active !== false), '成員');
      if (d.payerId != null) need('payerId', !!refs.members.find((m) => m.id === d.payerId && m.active !== false), '付款人');
      if (d.handlerId != null) need('handlerId', !!refs.handlers.find((h) => h.id === d.handlerId && h.active !== false), '經手人');
      if (!Array.isArray(d.allocations)) errs.push('allocations 須為陣列');
      else d.allocations.forEach((a, i) =>
        need(`allocations[${i}].accountId`, !!refs.accounts.find((x) => x.id === a?.accountId && x.active !== false), '科目'));
      if (!Array.isArray(d.months)) errs.push('months 須為陣列');
      if (d.source === 'donation') {
        if (d.memberId == null) errs.push('memberId 奉納需要成員');
        if (!Array.isArray(d.months) || !d.months.length) errs.push('months 奉納至少需要一個月份');
      }
    } else {
      if (!isObj(d.from)) errs.push('from：找不到可轉帳的來源');
      if (!isObj(d.to)) errs.push('to：找不到可轉入的目標');
      if (isObj(d.from) && isObj(d.to)) {
        if (d.from.kind === d.to.kind && d.from.id === d.to.id) errs.push('to 來源與目的不可相同');
        else if (!snapshot) errs.push('缺少餘額資料，無法驗證轉帳');
        else {
          const { from, to } = resolveSlots(d, refs, snapshot);
          if (!from) errs.push('from：找不到可轉帳的來源');
          if (!to) errs.push('to：找不到可轉入的目標');
          if (from && to && Number.isInteger(d.amount) && d.amount > 0) {
            const needRef = from.kind === 'account' && from.accountKind === 'reserve';
            const e = validateTransfer(from, to, d.amount, needRef ? String(d.decisionRef ?? '') : '', snapshot.main ?? 0);
            if (e) errs.push(e);
          }
        }
      }
    }
  } catch {
    errs.push('草稿格式錯誤');
  }
  return errs;
}

const resolveSlots = (d: TransferDraft, refs: Refs, snapshot: Snapshot | null) => {
  const slots = slotsFrom(snapshot, refs);
  const find = (r: { kind: string; id: number }) => slots.find((s) => s.kind === r.kind && s.id === r.id);
  return { from: find(d.from), to: find(d.to) };
};

export function draftToWrite(d: Draft, refs: Refs, snapshot: Snapshot | null, seq?: number):
  { tx: NewTransaction; lines: NewLine[]; sub?: { table: string; row: Record<string, unknown> } } {
  const errs = validateDraft(d, refs, '9999-12-31', snapshot); // 日期上限由呼叫端以 validateDraft 檢查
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
  const { from, to } = resolveSlots(d, refs, snapshot);
  if (!from || !to) throw new Error('找不到可轉帳的位置');
  return buildTransferWrite(from, to, d.amount, d.date, refs, d.decisionRef, seq);
}
