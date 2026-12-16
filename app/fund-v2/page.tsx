"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase-client';
import {
  getRefs, getLatestSnapshot, getPeriods, getLedgerRows,
  type Refs, type Snapshot, type FundPeriod, type LedgerRow,
} from '@/lib/fund-v2/api';
import { pageWindow } from '@/lib/fund-v2/ledger';
import { useRole } from '@/lib/fund-v2/role';
import { readView, writeView } from '@/lib/view-cache';
import BalanceCard from './ledger/BalanceCard';
import LedgerList from './ledger/LedgerList';

const periodLabel = (p: FundPeriod) => `${Number(p.month.split('-')[1])}月（第 ${p.period_no} 期）`;

export default function LedgerPage() {
  const role = useRole();
  const [refs, setRefs] = useState<Refs | null>(null);
  const [snap, setSnap] = useState<Snapshot | null | undefined>(undefined);
  const [periods, setPeriods] = useState<FundPeriod[] | null>(null);
  const [sel, setSel] = useState(0);
  const [more, setMore] = useState(0);
  const [rows, setRows] = useState<LedgerRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  // 基礎資料與快照（寫入後重載）
  useEffect(() => {
    let alive = true;
    // 上次的資料先顯示，背景再抓新的
    const cached = readView<{ r: Refs; s: typeof snap; p: FundPeriod[] }>('fund:base');
    if (cached && tick === 0) queueMicrotask(() => { if (alive) { setRefs(cached.r); setSnap(cached.s); setPeriods(cached.p); } });
    Promise.all([getRefs(supabase), getLatestSnapshot(supabase), getPeriods(supabase)])
      .then(([r, s, p]) => { if (alive) { setRefs(r); setSnap(s); setPeriods(p); writeView('fund:base', { r, s, p }); } })
      .catch((e) => { if (alive) setErr(String(e?.message ?? e)); });
    return () => { alive = false; };
  }, [tick]);

  const latestOrd = snap?.ord ?? 0;
  const win = useMemo(
    () => (periods && snap !== undefined ? pageWindow(periods, sel, more, latestOrd) : null),
    [periods, snap, sel, more, latestOrd],
  );

  useEffect(() => {
    if (!win || win.toOrd < win.fromOrd) { if (win) setRows([]); return; }
    let alive = true;
    const key = `fund:rows:${win.fromOrd}-${win.toOrd}`;
    const cachedRows = readView<LedgerRow[]>(key);
    if (cachedRows) setRows(cachedRows);
    getLedgerRows(supabase, win).then((r) => { if (alive) { setRows(r); writeView(key, r); } })
      .catch((e) => { if (alive) setErr(String(e?.message ?? e)); });
    return () => { alive = false; };
  }, [win?.fromOrd, win?.toOrd, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const hasEarlier = !!periods && sel + more < periods.length - 1;

  return (
    <div>
      <div className="flex items-end justify-between gap-3 mb-6">
        <div>
          <p className="caps">Ledger</p>
          <h1 className="page-title">帳</h1>
        </div>
        {periods && periods.length > 0 && (
          <select value={sel} onChange={(e) => { setSel(Number(e.target.value)); setMore(0); setRows([]); }}
            className="min-h-10 bg-surface-container border border-outline px-3 text-sm text-on-surface">
            {periods.map((p, i) => <option key={p.settlement_transaction_id} value={i}>{periodLabel(p)}</option>)}
          </select>
        )}
      </div>
      {err && <p role="alert" className="error-banner mb-3">！{err}</p>}
      {snap === undefined && !err && <p className="text-on-surface-variant text-sm">載入中...</p>}
      {snap && <BalanceCard snap={snap} refs={refs} />}
      {snap === null && <p className="text-on-surface-variant text-sm">尚無交易</p>}
      {snap !== undefined && (
        <LedgerList key={sel} rows={rows} refs={refs} isAccountant={role === 'accountant'}
          hasEarlier={hasEarlier} onLoadEarlier={() => setMore((m) => m + 1)} onChanged={reload} />
      )}
    </div>
  );
}
