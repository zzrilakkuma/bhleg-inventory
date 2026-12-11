"use client";

import { useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { fmtAmount, todayISO } from '@/lib/fund';
import { supabase } from '@/lib/supabase-client';
import { claimExpenses, claimStorageOf } from '@/lib/fund-v2/claim';
import { waiveClaims } from '@/lib/fund-v2/expense';
import { Amount, Card } from '../ui';
import type { TodoItem } from '@/lib/fund-v2/todo';
import type { Refs, UnclaimedExpense } from '@/lib/fund-v2/api';

export default function TodoCard({ items, isAccountant, copyText, refs, unclaimed, onChanged }: {
  items: TodoItem[]; isAccountant: boolean; copyText: string; refs: Refs; unclaimed: UnclaimedExpense[]; onChanged: () => void;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const [confirmWaive, setConfirmWaive] = useState<number | null>(null);
  if (!items.length) return null;

  const claim = async (e: UnclaimedExpense) => {
    if (busy != null) return;
    setBusy(e.transaction_id);
    try {
      await claimExpenses(supabase, [e], todayISO(), refs);
      toast.success(`已請款：${e.vendor ?? ''} ${fmtAmount(Math.abs(e.amount))}`);
      onChanged();
    } catch (err) { toast.error(err instanceof Error ? err.message : '請款失敗'); }
    finally { setBusy(null); }
  };
  const waive = async (e: UnclaimedExpense) => {
    if (busy != null) return;
    if (confirmWaive !== e.transaction_id) { setConfirmWaive(e.transaction_id); return; }
    setBusy(e.transaction_id);
    try {
      await waiveClaims(supabase, [e.transaction_id]);
      toast.success(`已放棄請款：${e.vendor ?? ''}，這筆不算進支出`);
      setConfirmWaive(null);
      onChanged();
    } catch (err) { toast.error(err instanceof Error ? err.message : '更新失敗'); }
    finally { setBusy(null); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(copyText); toast.success('已複製名單'); }
    catch { toast.error('複製失敗'); }
  };
  return (
    <Card className="mb-4">
      <div className="caps mb-2">要做的事</div>
      <ul className="divide-y divide-outline">
        {items.map((it, i) => {
          if (it.kind === 'payable') {
            return (
              <li key={`p${it.payable.id}`}>
                <Link href="/fund-v2/payables" className="flex items-center justify-between py-2 gap-3">
                  <span className={`text-sm text-on-surface ${it.overdue ? 'font-semibold' : ''}`}>
                    {it.payable.title}
                    {it.payable.due_on && <span className="num text-xs text-on-surface-variant ml-2">{it.payable.due_on.slice(5).replace('-', '/')}{it.overdue ? ' 逾期' : ''}</span>}
                  </span>
                  <span>
                    <Amount value={it.payable.amount} size="sm" kind="neutral" />
                  </span>
                </Link>
              </li>
            );
          }
          if (it.kind === 'unclaimed') {
            return (
              <li key={`u${i}`} className="py-2 text-sm text-on-surface">
                <div>待請款代墊 {it.count} 筆 ｜ <span className="num">{fmtAmount(Math.abs(it.sum))}</span></div>
                <ul className="mt-2 space-y-2">
                  {unclaimed.map((e) => {
                    const who = refs.advancers.find((a) => a.id === e.advancer_id)?.name;
                    const st = claimStorageOf(e, refs);
                    const asking = confirmWaive === e.transaction_id;
                    return (
                      <li key={e.transaction_id} className="border border-outline px-3 py-2">
                        <div className="flex justify-between gap-3">
                          <span className="min-w-0 truncate">{e.vendor ?? e.title.split('\n')[0]}</span>
                          <span className="num">{fmtAmount(Math.abs(e.amount))}</span>
                        </div>
                        <div className="text-xs text-on-surface-variant mt-1">
                          {e.occurred_on.slice(5).replace('-', '/')}{who ? ` ・${who}墊` : ''}{st ? ` ・請款從「${st.name}」付` : ''}
                        </div>
                        {isAccountant && (
                          <div className="flex gap-2 mt-2">
                            <button type="button" disabled={busy != null} onClick={() => claim(e)}
                              className="btn-primary flex-1 min-h-10 text-sm">
                              {busy === e.transaction_id && !asking ? '請款中...' : '請款'}
                            </button>
                            <button type="button" disabled={busy != null} onClick={() => waive(e)}
                              className={`flex-1 text-sm ${asking ? 'btn-danger' : 'btn-secondary'}`}>
                              {asking ? '確定放棄？再按一次' : '放棄'}
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          }
          if (it.kind === 'group_due') {
            return (
              <li key={`g${i}`}>
                {isAccountant
                  ? <Link href="/fund-v2/record" className="block py-2 text-sm text-on-surface">上個月尚未彙整：{it.names.join('、')}</Link>
                  : <span className="block py-2 text-sm text-on-surface">上個月尚未彙整：{it.names.join('、')}</span>}
              </li>
            );
          }
          return (
            <li key={`n${i}`} className="flex items-center justify-between py-2 text-sm text-on-surface">
              <Link href="/fund-v2/monthly" className="flex-1 py-1">未繳 {it.count} 人</Link>
              {isAccountant && (
                <button type="button" onClick={copy} className="btn-secondary text-xs">
                  複製名單
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
