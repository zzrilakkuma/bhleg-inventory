"use client";

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase-client';
import { insertTransaction } from '@/lib/fund-db';
import { fmtAmount, todayISO } from '@/lib/fund';
import type { Refs } from '@/lib/fund-v2/api';
import { buildGroupSummaryWrite, groupSummaryDefaultDate } from '@/lib/fund-v2/expense';
import { nextSeq } from '@/lib/fund-v2/seq';
import { Sheet } from '../ui';

const inputCls = 'field';
const btnCls = 'btn-primary w-full mt-4';

export function GroupSummarySheet({ open, onClose, refs, onDone }: {
  open: boolean; onClose: () => void; refs: Refs; onDone: () => void;
}) {
  const groups = refs.accounts.filter((a) => a.active && a.kind === 'group');
  const now = new Date();
  const [accountId, setAccountId] = useState<number>(groups[0]?.id ?? 0);
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const [date, setDate] = useState(() => groupSummaryDefaultDate(month, todayISO()));
  const [items, setItems] = useState<{ desc: string; amount: string }[]>([{ desc: '', amount: '' }]);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!accountId && groups[0]) setAccountId(groups[0].id); }, [groups, accountId]);

  const set = (i: number, p: Partial<{ desc: string; amount: string }>) =>
    setItems((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const monthOk = /^\d{4}-\d{2}$/.test(month);
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const changeMonth = (m: string) => {
    setMonth(m);
    if (/^\d{4}-\d{2}$/.test(m)) setDate(groupSummaryDefaultDate(m, todayISO()));
  };
  const valid = items.filter((x) => Number(x.amount) > 0);
  const total = valid.reduce((s, x) => s + Number(x.amount), 0);

  const submit = async () => {
    if (!valid.length || !accountId || busy || !monthOk || !dateOk) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.from('fund_transactions').select('occurred_on, seq').eq('occurred_on', date);
      if (error) throw error;
      const seq = nextSeq((data ?? []) as { occurred_on: string; seq: number }[], date);
      const w = buildGroupSummaryWrite({
        groupAccountId: accountId, month, date, seq, refs,
        items: valid.map((x) => ({ desc: x.desc.trim() || '支出', amount: Number(x.amount) })),
      });
      await insertTransaction(w.tx, w.lines);
      toast.success('已記下小組彙整');
      setItems([{ desc: '', amount: '' }]);
      onDone(); onClose();
    } catch (e: any) { toast.error(e?.message ?? '寫入失敗'); } finally { setBusy(false); }
  };

  return (
    <Sheet open={open} onClose={onClose} title="小組彙整">
      {groups.length === 0 ? <p className="text-sm text-on-surface-variant">沒有小組科目</p> : (
        <>
          <div className="text-xs text-on-surface-variant mb-1">小組</div>
          <select value={accountId} onChange={(e) => setAccountId(Number(e.target.value))} className={inputCls}>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <div className="text-xs text-on-surface-variant mb-1 mt-3">月份</div>
          <input type="month" value={month} onChange={(e) => changeMonth(e.target.value)} className={inputCls} />
          <label htmlFor="group-summary-date" className="block text-xs text-on-surface-variant mb-1 mt-3">日期</label>
          <input id="group-summary-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          <div className="text-xs text-on-surface-variant mb-1 mt-3">項目</div>
          {items.map((it, i) => (
            <div key={i} className="flex gap-2 mb-2">
              <input value={it.desc} placeholder="說明" onChange={(e) => set(i, { desc: e.target.value })} className={inputCls} />
              <input inputMode="numeric" value={it.amount} placeholder="金額" className={`${inputCls} !w-28 shrink-0 num`}
                onChange={(e) => set(i, { amount: e.target.value.replace(/[^\d]/g, '') })} />
            </div>
          ))}
          <button type="button" className="btn-secondary text-sm" onClick={() => setItems((l) => [...l, { desc: '', amount: '' }])}>＋ 加一項</button>
          <div className="text-sm text-on-surface-variant mt-3 num">合計 −{fmtAmount(total)}</div>
          <button type="button" className={btnCls} disabled={!valid.length || busy || !monthOk || !dateOk} onClick={submit}>
            {busy ? '寫入中...' : '記下'}
          </button>
        </>
      )}
    </Sheet>
  );
}
