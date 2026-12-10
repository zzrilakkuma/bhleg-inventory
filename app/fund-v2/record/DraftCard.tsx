"use client";

import { fmtAmount, INCOME_SOURCE_LABEL } from '@/lib/fund';
import type { Refs, Snapshot } from '@/lib/fund-v2/api';
import { expenseImpact, type ExpenseWrite } from '@/lib/fund-v2/expense';
import { afterTransfer } from '@/lib/fund-v2/transfer';
import { backdateWarning } from '@/lib/fund-v2/ledger';
import { draftToWrite, incomeStorage, type Draft } from '@/lib/fund-ai/draft';
import type { CardState } from '@/lib/fund-ai/cards';
import { Card } from '../ui';

export interface DupHint { transactionId: number; date: string; vendor: string; amount: number; reason: 'voucher' | 'vendor-amount' }

const KIND_LABEL = { expense: '支出', income: '收入', transfer: '轉帳' } as const;
const GUESS = 'text-on-surface underline decoration-dotted underline-offset-4'; // 推測欄位：虛線底線，不靠顏色
const btn = 'flex-1 !min-h-10 text-sm';

export default function DraftCard({ draft: d, refs, snapshot, lastSettledOn, state, errors, dups, payableTitle, locked, onWrite, onSkip, onUnlink, onEdit }: {
  draft: Draft; refs: Refs; snapshot: Snapshot | null; lastSettledOn: string | null; state: CardState; errors: string[]; dups: DupHint[];
  payableTitle: string | null; locked: boolean; onWrite: () => void; onSkip: () => void; onUnlink: () => void; onEdit: () => void;
}) {
  const g = (...fields: string[]) => (fields.some((f) => d.guessed?.includes(f)) ? GUESS : 'text-on-surface');
  const name = <T extends { id: number }>(list: T[], id: number | null | undefined, key: (x: T) => string) => {
    const x = id == null ? undefined : list.find((i) => i.id === id);
    return x ? key(x) : '—';
  };
  const storage = (id: number | null) => name(refs.storages, id, (s) => s.name);
  const account = (id: number | null) => name(refs.accounts, id, (a) => a.name);
  const slot = (r: { kind: 'storage' | 'account'; id: number }) => (r.kind === 'storage' ? storage(r.id) : account(r.id));
  const open = state.status === 'draft' || state.status === 'failed';
  const backdate = typeof d.date === 'string' ? backdateWarning(d.date, lastSettledOn) : null;
  const warn = dups.length > 0 || (d.kind === 'expense' && d.payableId != null) || (open && !!backdate);
  // 收入卡只顯示會寫入的欄位：成員／付款人／月份／收法／經手人只在奉納寫入（同 buildIncomeWrite）
  const donation = d.kind === 'income' && d.source === 'donation';

  let impact: React.ReactNode = null;
  if (!errors.length) {
    try {
      const w = draftToWrite(d, refs, snapshot);
      if (d.kind === 'expense') {
        const ew = w as ExpenseWrite;
        const main = refs.accounts.find((a) => a.kind === 'main');
        const rows = afterTransfer(snapshot, ew, refs).filter((r) => r.label !== main?.name);
        const m = expenseImpact(ew, main?.id);
        impact = ew.tx.off_ledger ? '之後請款：先不算進支出'
          : [...rows.map((r) => `${r.label} ${fmtAmount(r.before)} → ${fmtAmount(r.after)}`),
            m === 0 ? '零用金不變' : `零用金 −${fmtAmount(Math.abs(m))}`].join('；');
      } else {
        const rows = afterTransfer(snapshot, w, refs);
        impact = rows.map((r) => `${r.label} ${fmtAmount(r.before)} → ${fmtAmount(r.after)}`).join('；') || '餘額不變';
      }
    } catch (e) {
      impact = <span className="text-error">！{e instanceof Error ? e.message : String(e)}</span>;
    }
  }

  return (
    <Card className={state.status === 'skipped' ? 'opacity-50' : state.status === 'written' ? 'border-on-surface' : ''}>
      <div className="flex justify-between text-xs text-on-surface-variant">
        <span>{KIND_LABEL[d.kind]} · <span className={g('date')}>{d.date.replaceAll('-', '/')}</span></span>
        {warn && <span className="caution-label !mr-0 text-on-surface" aria-label="有提醒">注意</span>}
      </div>

      <div className="flex justify-between items-baseline gap-3 mt-1">
        <span className="min-w-0 break-words">
          {d.kind === 'expense' && <><span className={g('vendor')}>【{d.vendor}】</span><span className={g('description')}>{d.description}</span></>}
          {d.kind === 'income' && <><span className={g('source')}>{INCOME_SOURCE_LABEL[d.source] ?? d.source}</span>{' '}
            {donation ? <span className={g('memberId')}>{name(refs.members, d.memberId, (m) => m.nickname)}</span>
              : <span className={g('description')}>{d.description}</span>}</>}
          {d.kind === 'transfer' && <><span className={g('from')}>{slot(d.from)}</span> → <span className={g('to')}>{slot(d.to)}</span></>}
        </span>
        <span className={`num shrink-0 ${d.guessed?.includes('amount') ? GUESS : d.kind === 'income' ? 'text-on-surface font-bold' : d.kind === 'expense' ? 'text-on-surface-variant' : 'text-on-surface'}`}>
          {d.kind === 'expense' ? '−' : d.kind === 'income' ? '+' : ''}{fmtAmount(d.amount)}
        </span>
      </div>

      <div className="mt-2 space-y-0.5 text-sm text-on-surface-variant">
        {d.kind === 'expense' && <>
          {d.advancerId != null
            ? <div>代墊 <span className={g('advancerId')}>{name(refs.advancers, d.advancerId, (a) => a.name)}（未請款）</span></div>
            : <div>科目 <span className={g('accountId')}>{account(d.accountId)}</span>　存放 <span className={g('storageId')}>{storage(d.storageId)}</span></div>}
          {d.tags.length > 0 && <div>標籤 <span className={g('tags')}>{d.tags.map((t) => `#${t}`).join(' ')}</span></div>}
          {d.voucher && <div>憑證 <span className={g('voucher')}>{d.voucher}</span></div>}
          {d.note?.trim() && <div>備註 <span className={g('note')}>{d.note}</span></div>}
        </>}
        {d.kind === 'income' && <>
          <div>存放 <span className={g(donation ? 'method' : 'storageId')}>{incomeStorage(d, refs)?.name ?? '—'}</span>
            {donation && <>　<span className={g('method', 'last5')}>
              {d.method === 'cash' ? '現金' : `轉帳${d.last5 ? ` 末五碼 ${d.last5}` : ''}`}</span></>}</div>
          {donation && d.payerId != null && <div>付款人 <span className={g('payerId')}>{name(refs.members, d.payerId, (m) => m.nickname)}</span></div>}
          {donation && d.months.length > 0 && <div>月份 <span className={g('months')}>{d.months.join('、')}</span></div>}
          {d.allocations.length > 0 && <div>專款 <span className={g('allocations')}>
            {d.allocations.map((a) => `${account(a.accountId)} ${fmtAmount(a.amount)}`).join('、')}</span></div>}
          {donation && d.method === 'cash' && d.handlerId != null && <div>經手 <span className={g('handlerId')}>{name(refs.handlers, d.handlerId, (h) => h.name)}</span></div>}
          {d.message?.trim() && <div>留言 <span className={g('message')}>{d.message}</span></div>}
        </>}
        {d.kind === 'transfer' && d.decisionRef && <div>依據 <span className={g('decisionRef')}>{d.decisionRef}</span></div>}
        {d.notes && <div className="text-on-surface-variant">{d.notes}</div>}
        {impact && <div>影響：{impact}</div>}
      </div>

      {errors.length > 0 && (
        <ul role="alert" className="mt-2 text-sm text-error list-none">{errors.map((e) => <li key={e}>！{e}</li>)}</ul>
      )}
      {open && backdate && <p className="caution mt-2"><span className="caution-label">注意</span>{backdate}</p>}
      {dups.map((x) => (
        <p key={x.transactionId} className="caution mt-2">
          <span className="caution-label">注意</span>{x.reason === 'voucher' ? `同憑證號碼已有一筆（#${x.transactionId}）`
            : `${x.date.slice(5).replace('-', '/')} 已有${x.vendor} ${fmtAmount(x.amount)} 一筆`}
        </p>
      ))}
      {d.kind === 'expense' && d.payableId != null && (
        <div className="caution mt-2 flex items-center justify-between gap-2">
          <span><span className="caution-label">注意</span>對應應付：{payableTitle ?? `#${d.payableId}`}</span>
          {open && <button type="button" onClick={onUnlink} disabled={locked} className="btn-secondary shrink-0 !min-h-8 text-xs">取消對應</button>}
        </div>
      )}

      {state.status === 'written' && <>
        <p className="mt-3 text-sm text-on-surface font-semibold">已寫入（交易 #{state.txId}）</p>
        {state.warning && <p role="alert" className="caution mt-2"><span className="caution-label">注意</span>{state.warning}</p>}
      </>}
      {state.status === 'skipped' && <p className="mt-3 text-sm text-on-surface-variant">已略過</p>}
      {state.status === 'failed' && <p role="alert" className="error-banner mt-3">！寫入失敗：{state.error}</p>}
      {(open || state.status === 'writing') && (
        <div className="flex gap-2 mt-3">
          {!errors.length && (
            <button type="button" onClick={onWrite} disabled={locked || state.status === 'writing'} className={`btn-primary ${btn}`}>
              {state.status === 'writing' ? '寫入中...' : state.status === 'failed' ? '重試寫入' : '寫入'}
            </button>
          )}
          <button type="button" onClick={onEdit} disabled={locked || state.status === 'writing'} className={`btn-secondary ${btn}`}>在表單中編輯</button>
          <button type="button" onClick={onSkip} disabled={locked || state.status === 'writing'} className={`btn-secondary ${btn} text-on-surface-variant`}>略過</button>
        </div>
      )}
    </Card>
  );
}
