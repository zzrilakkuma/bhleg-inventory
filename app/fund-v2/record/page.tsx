"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase-client';
import { getRefs, getLatestSnapshot, getPeriods, type Refs, type Snapshot } from '@/lib/fund-v2/api';
import { useRole } from '@/lib/fund-v2/role';
import { RoleGate } from '../role-gate';
import { Amount } from '../ui';
import ExpenseForm from './ExpenseForm';
import IncomeForm from './IncomeForm';
import TransferForm from './TransferForm';
import ChatPanel, { type ChatPanelHandle } from './ChatPanel';
import type { Draft } from '@/lib/fund-ai/draft';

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
  // 「在表單中編輯」：正在表單裡編輯的草稿（來源標 ai）；formKey 讓換草稿時表單重新掛載
  const [editing, setEditing] = useState<Draft | null>(null);
  const [formKey, setFormKey] = useState(0);
  const chatRef = useRef<ChatPanelHandle>(null);
  const router = useRouter();
  // 清掉網址殘留的 ?payable（草稿只用自己的應付）
  const editDraft = (d: Draft) => { router.replace('/fund-v2/record'); setEditing(d); setFormKey((k) => k + 1); setMode(d.kind); };
  const reloadSnap = useCallback(() => {
    getLatestSnapshot(supabase).then(setSnap).catch((e) => setErr(String(e?.message ?? e)));
  }, []);
  // 表單存檔：對應的卡變已寫入；之後同一張表單再記的帳回到一般來源（不重新掛載，保留應付失敗提示）
  const onFormSaved = (r?: { txId: number; warning: string | null }) => {
    reloadSnap();
    if (editing && r) { chatRef.current?.markFormSaved(editing.id, r.txId, r.warning); setEditing(null); }
  };
  const formProps = (kind: Draft['kind']) => ({
    onSaved: onFormSaved, source: editing?.kind === kind ? 'ai' as const : undefined,
  });

  useEffect(() => {
    getRefs(supabase).then(setRefs).catch((e) => setErr(String(e?.message ?? e)));
    // 補記提醒用；讀不到就不提醒，不擋記帳
    getPeriods(supabase).then((ps) => setLastSettledOn(ps[0]?.settled_on ?? null)).catch(() => {});
    reloadSnap();
  }, [reloadSnap]);

  return (
    <RoleGate accountant>
      <div className="max-w-lg">
        <div className="flex items-end justify-between gap-3 mb-6">
          <div>
            <p className="caps">Record</p>
            <h1 className="page-title">記</h1>
          </div>
          <div className="text-sm text-on-surface-variant">零用金 {snap ? <Amount value={snap.main} size="base" /> : <span className="text-on-surface-variant">…</span>}</div>
        </div>
        <div className="flex gap-2 mb-6">
          {modes.map((m) => (
            <button key={m.k} type="button" onClick={() => { if (m.k !== mode) setEditing(null); setMode(m.k); if (m.k === 'chat') setChatSeen(true); }} aria-pressed={mode === m.k}
              className={`flex-1 min-h-10 border text-sm transition-colors duration-150 ${mode === m.k
                ? 'border-primary bg-primary text-on-primary font-semibold' : 'border-outline text-on-surface hover:bg-on-surface/8 active:bg-surface-container'}`}>
              {m.label}
            </button>
          ))}
        </div>
        {err && <p role="alert" className="error-banner mb-3">！{err}</p>}
        {!refs && !err && <p className="text-on-surface-variant text-sm">載入中...</p>}
        {refs && mode === 'expense' && <Suspense fallback={null}><ExpenseForm key={formKey} {...formProps('expense')} refs={refs} lastSettledOn={lastSettledOn}
          draft={editing?.kind === 'expense' ? editing : undefined} /></Suspense>}
        {refs && mode === 'income' && <IncomeForm key={formKey} {...formProps('income')} refs={refs} lastSettledOn={lastSettledOn}
          draft={editing?.kind === 'income' ? editing : undefined} />}
        {refs && mode === 'transfer' && <TransferForm key={formKey} {...formProps('transfer')} refs={refs} snapshot={snap} lastSettledOn={lastSettledOn}
          draft={editing?.kind === 'transfer' ? editing : undefined} />}
        {refs && isAccountant && (mode === 'chat' || chatSeen) && (
          <div hidden={mode !== 'chat'}><ChatPanel ref={chatRef} refs={refs} snapshot={snap} lastSettledOn={lastSettledOn} onSaved={reloadSnap} onEdit={editDraft} editingId={editing?.id ?? null} /></div>
        )}
      </div>
    </RoleGate>
  );
}
