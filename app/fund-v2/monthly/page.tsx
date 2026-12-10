"use client";

import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase-client';
import { recentMonths, todayISO, fmtAmount } from '@/lib/fund';
import { getRefs, getDonationsForMonths } from '@/lib/fund-v2/api';
import { donationGrid, type DonationRow, type Cell } from '@/lib/fund-v2/membership';
import { parseSettings } from '@/lib/fund-v2/settings';
import type { FundMember } from '@/lib/fund';
import { Card, Chip } from '../ui';

const SPANS = [6, 12] as const;

const CellView = ({ c }: { c: Cell }) => {
  if (c.state === 'paid') return <span className="num text-on-surface">{fmtAmount(c.amount)}</span>;
  if (c.state === 'covered') return <span role="img" aria-label="已含在另一筆奉納" className="text-on-surface">✓</span>;
  // 未繳不靠顏色：細框「未」字
  if (c.state === 'unpaid') return <span role="img" aria-label="未繳" className="inline-block border border-on-surface px-1 text-xs leading-4 text-on-surface">未</span>;
  return <span role="img" aria-label="不在籍或未到期" className="text-on-surface-variant">·</span>;
};

export default function MonthlyPage() {
  const [span, setSpan] = useState<(typeof SPANS)[number]>(6);
  const [members, setMembers] = useState<FundMember[] | null>(null);
  const [dueDay, setDueDay] = useState(14);
  const [rows, setRows] = useState<DonationRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const months = useMemo(() => recentMonths(span), [span]);

  useEffect(() => {
    getRefs(supabase).then((r) => { setMembers(r.members); setDueDay(parseSettings(r.settings).donation_due_day); })
      .catch((e) => setErr(String(e?.message ?? e)));
  }, []);
  useEffect(() => {
    let stale = false;
    setRows(null); setErr(null);
    getDonationsForMonths(supabase, months)
      .then((r) => { if (!stale) setRows(r); })
      .catch((e) => { if (!stale) setErr(String(e?.message ?? e)); });
    return () => { stale = true; };
  }, [months]);

  const grid = useMemo(
    () => (members && rows ? donationGrid(members, months, rows, todayISO(), dueDay) : []),
    [members, rows, months, dueDay],
  );
  const totals = useMemo(() => months.map((_, i) => grid.reduce((s, r) => {
    const c = r.cells[i];
    return c.state === 'paid' ? s + c.amount : s;
  }, 0)), [grid, months]);

  if (err) return <div role="alert" className="error-banner">！載入失敗：{err}</div>;
  const loading = !members || !rows;

  return (
    <div className="max-w-3xl space-y-4">
      <div className="mb-6">
        <p className="caps">Monthly</p>
        <h1 className="page-title">每月奉納一覽</h1>
      </div>
      <div className="flex flex-wrap gap-2">
        {SPANS.map((n) => <Chip key={n} on={span === n} onClick={() => setSpan(n)}>{n} 個月</Chip>)}
      </div>
      {loading ? <div className="text-on-surface-variant text-sm">載入中...</div> : (
      <Card className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-xs text-on-surface-variant">
                <th scope="col" className="sticky left-0 z-10 bg-surface text-left font-normal px-3 py-2">成員</th>
                {months.map((m) => <th key={m} scope="col" className="font-normal px-3 py-2 whitespace-nowrap text-right num">{m.slice(2).replace('-', '/')}</th>)}
              </tr>
            </thead>
            <tbody>
              {grid.map(({ member, cells }) => (
                <tr key={member.id} className="border-t border-outline-variant">
                  <th scope="row" className="sticky left-0 z-10 bg-surface text-left font-normal px-3 py-2 whitespace-nowrap text-on-surface">{member.nickname}</th>
                  {cells.map((c, i) => <td key={months[i]} className="px-3 py-2 text-right whitespace-nowrap"><CellView c={c} /></td>)}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-outline">
                <th scope="row" className="sticky left-0 z-10 bg-surface text-left font-normal px-3 py-2 text-on-surface-variant">合計</th>
                {totals.map((t, i) => <td key={months[i]} className="px-3 py-2 text-right whitespace-nowrap num font-bold text-on-surface">{fmtAmount(t)}</td>)}
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
      )}
      <p className="text-xs text-on-surface-variant">✓ 已含在另一筆奉納（一次繳多個月時，金額記在收款那個月）</p>
    </div>
  );
}
