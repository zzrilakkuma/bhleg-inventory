"use client";

import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { DURATION, EASE_OUT } from '@/lib/motion';
import { CATEGORIES, type FundCategory } from '@/lib/fund';
import type { LedgerRow, Refs } from '@/lib/fund-v2/api';
import { categoryOf, groupByDate, rowSummary, dateOf } from '@/lib/fund-v2/ledger';
import { Amount, Chip } from '../ui';
import RowDetail from './RowDetail';

const md = (d: string) => { const [, m, day] = d.split('-'); return `${Number(m)}/${Number(day)}`; };
const ymd = (d: string) => { const [y, m, day] = d.split('-'); return `${y}/${Number(m)}/${Number(day)}`; };

export default function LedgerList({ rows, refs, isAccountant, hasEarlier, onLoadEarlier, onChanged }: {
  rows: LedgerRow[]; refs: Refs | null; isAccountant: boolean;
  hasEarlier: boolean; onLoadEarlier: () => void; onChanged: () => void;
}) {
  const [cat, setCat] = useState<FundCategory | null>(null);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      if (cat && categoryOf(r) !== cat) return false;
      if (needle && !(`${r.title} ${r.vendor ?? ''}`.toLowerCase().includes(needle))) return false;
      return true;
    });
    return groupByDate(filtered);
  }, [rows, cat, q]);

  // 只有第一次有資料時整批淡入（不位移、不錯開）；之後篩選、搜尋、載入更早、重新整理都不重播。
  const [introDone, setIntroDone] = useState(false);
  useEffect(() => {
    if (introDone || rows.length === 0) return;
    const t = setTimeout(() => setIntroDone(true), 0);
    return () => clearTimeout(t);
  }, [introDone, rows.length]);
  const enter = {
    initial: introDone ? false : { opacity: 0 },
    animate: { opacity: 1 },
    transition: { duration: DURATION.slow, ease: EASE_OUT },
  } as const;

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <Chip on={cat === null} onClick={() => setCat(null)}>全部</Chip>
        {CATEGORIES.map((c) => <Chip key={c} on={cat === c} onClick={() => setCat(c)}>{c}</Chip>)}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜尋標題／店家"
          className="field hidden md:block ml-auto !w-56 !min-h-10 text-sm" />
      </div>

      <div className="mt-3">
        {groups.length === 0 && <p className="text-on-surface-variant text-sm py-6 text-center">沒有符合的紀錄</p>}
        {groups.map((g) => (
          <section key={`${g.date}#${g.rows[0].id}`}>
            {/* sticky 標題只動 opacity，transform 會破壞 sticky */}
            <motion.div {...enter}
              className="caps sticky top-0 z-10 bg-surface pt-4 pb-1 px-1 !tracking-[0.12em] border-b border-outline num">{ymd(g.date)}</motion.div>
            {g.rows.map((r) => {
              const s = rowSummary(r);
              const open = openId === r.id;
              return (
                <motion.div key={r.id} {...enter} className="border-b border-outline-variant">
                  <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : r.id)}
                    className="w-full text-left grid grid-cols-[max-content_minmax(0,1fr)_max-content_max-content] gap-x-3 items-baseline px-1 py-3 transition-colors duration-150 hover:bg-on-surface/8 active:bg-surface-container">
                    <span className="text-xs text-on-surface-variant num">{md(dateOf(r))}</span>
                    <span className="min-w-0 text-sm text-on-surface">
                      <span className="block truncate">{s.title}</span>
                      {r.off_ledger && <span className="badge-offbook mt-1">
                        帳外{r.claim_status === 'waived' ? '・放棄請款' : r.claim_status === 'unclaimed' ? '・待請款' : ''}</span>}
                    </span>
                    <span className="text-right min-w-[4.5rem]">
                      {s.amount == null
                        ? <span className="text-on-surface-variant">—</span>
                        : r.off_ledger
                          ? <Amount value={s.amount} kind="neutral" size="sm" />
                          : s.kind === 'in'
                            ? <Amount value={s.amount} kind="in" size="sm" />
                            : <Amount value={s.kind === 'out' ? -s.amount : s.amount} kind={s.kind} size="sm" />}
                    </span>
                    <span className="text-right min-w-[3.5rem] text-xs text-on-surface-variant"><Amount value={r.main} size="sm" kind="neutral" /></span>
                  </button>
                  {open && <RowDetail row={r} refs={refs} isAccountant={isAccountant} onChanged={onChanged} />}
                </motion.div>
              );
            })}
          </section>
        ))}
      </div>
      {hasEarlier && (
        <button type="button" onClick={onLoadEarlier} className="btn-secondary mt-4 w-full text-sm">載入更早…</button>
      )}
    </div>
  );
}
