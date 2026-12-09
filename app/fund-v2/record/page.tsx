"use client";

import { Suspense, useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase-client';
import { getRefs, getLatestSnapshot, getPeriods, type Refs, type Snapshot } from '@/lib/fund-v2/api';
import { useRole } from '@/lib/fund-v2/role';
import { RoleGate } from '../role-gate';
import { Amount } from '../ui';
import ExpenseForm from './ExpenseForm';
import IncomeForm from './IncomeForm';
import TransferForm from './TransferForm';
import ChatPanel from './ChatPanel';

type Mode = 'expense' | 'income' | 'transfer' | 'chat';
const MODES: { k: Mode; label: string }[] = [
  { k: 'expense', label: '支出' }, { k: 'income', label: '收入' }, { k: 'transfer', label: '轉帳' }, { k: 'chat', label: '對話' },
];

export default function RecordPage() {
  const [mode, setMode] = useState<Mode>('expense');
  const [refs, setRefs] = useState<Refs | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [lastSettledOn, setLastSettledOn] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const isAccountant = useRole() === 'accountant'; // 對話分頁只給會計
  const modes = MODES.filter((m) => m.k !== 'chat' || isAccountant);
  // 開過對話後保持掛載（切到其他分頁只隱藏），對話與草稿才不會遺失
  const [chatSeen, setChatSeen] = useState(false);

  const reloadSnap = useCallback(() => {
    getLatestSnapshot(supabase).then(setSnap).catch((e) => setErr(String(e?.message ?? e)));
  }, []);
  useEffect(() => {
    getRefs(supabase).then(setRefs).catch((e) => setErr(String(e?.message ?? e)));
    // 補記提醒用；讀不到就不提醒，不擋記帳
    getPeriods(supabase).then((ps) => setLastSettledOn(ps[0]?.settled_on ?? null)).catch(() => {});
    reloadSnap();
  }, [reloadSnap]);

  return (
    <RoleGate accountant>
      <div className="max-w-lg">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-xl font-bold">記</h1>
          <div className="text-sm text-gray-400">零用金 {snap ? <Amount value={snap.main} size="base" /> : <span className="text-gray-600">…</span>}</div>
        </div>
        <div className="flex gap-2 mb-4">
          {modes.map((m) => (
            <button key={m.k} type="button" onClick={() => { setMode(m.k); if (m.k === 'chat') setChatSeen(true); }} aria-pressed={mode === m.k}
              className={`flex-1 py-2 rounded border text-sm ${mode === m.k
                ? 'border-[#00FF41] text-[#00FF41] bg-[rgba(0,255,65,0.1)]' : 'border-[#333333] text-gray-400'}`}>
              {m.label}
            </button>
          ))}
        </div>
        {err && <p role="alert" className="text-[#FF0055] text-sm mb-3">{err}</p>}
        {!refs && !err && <p className="text-gray-500 text-sm">載入中...</p>}
        {refs && mode === 'expense' && <Suspense fallback={null}><ExpenseForm refs={refs} lastSettledOn={lastSettledOn} onSaved={reloadSnap} /></Suspense>}
        {refs && mode === 'income' && <IncomeForm refs={refs} lastSettledOn={lastSettledOn} onSaved={reloadSnap} />}
        {refs && mode === 'transfer' && <TransferForm refs={refs} snapshot={snap} onSaved={reloadSnap} />}
        {refs && isAccountant && (mode === 'chat' || chatSeen) && (
          <div hidden={mode !== 'chat'}><ChatPanel refs={refs} snapshot={snap} onSaved={reloadSnap} /></div>
        )}
      </div>
    </RoleGate>
  );
}
