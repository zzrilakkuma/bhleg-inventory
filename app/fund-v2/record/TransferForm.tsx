"use client";

import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase-client';
import { insertTransaction, type TxSource } from '@/lib/fund-db';
import { fmtAmount } from '@/lib/fund';
import type { Refs, Snapshot } from '@/lib/fund-v2/api';
import { emergencyDecisionRef, getEmergencies, openEmergency, type Emergency } from '@/lib/fund-v2/emergency';
import { backdateWarning } from '@/lib/fund-v2/ledger';
import { nextSeq } from '@/lib/fund-v2/seq';
import { afterTransfer, buildTransferWrite, slotsFrom, validateTransfer } from '@/lib/fund-v2/transfer';
import type { TransferDraft } from '@/lib/fund-ai/draft';
import { transferFormState } from '@/lib/fund-ai/prefill';
import { Amount, Card, Chip, SectionLabel } from '../ui';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const inputCls = 'w-full bg-black border border-[#333333] rounded px-3 py-2 text-white text-base focus:border-[#00FF41] outline-none';
const keyOf = (s: { kind: string; id: number }) => `${s.kind}:${s.id}`;

export default function TransferForm({ refs, snapshot, lastSettledOn = null, onSaved, draft, source }: {
  refs: Refs; snapshot: Snapshot | null; lastSettledOn?: string | null; onSaved: (r?: { txId: number; warning: string | null }) => void;
  draft?: TransferDraft; source?: TxSource;
}) {
  const slots = useMemo(() => slotsFrom(snapshot, refs), [snapshot, refs]);
  const [init] = useState(() => (draft ? transferFormState(draft, today()) : null)); // 草稿只在 mount 時讀
  const [fromKey, setFromKey] = useState<string | null>(init?.fromKey ?? null);
  const [toKey, setToKey] = useState<string | null>(init?.toKey ?? null);
  const [amount, setAmount] = useState(init?.amount ?? '');
  const [amtTouched, setAmtTouched] = useState(false);
  const [ref, setRef] = useState(init?.ref ?? '');
  // 表單本身記當天；只有從草稿帶入時沿用草稿日期（存檔一次後回到當天）
  const [draftDate, setDraftDate] = useState<string | null>(init?.date ?? null);
  const [busy, setBusy] = useState(false);
  const [emergency, setEmergency] = useState<Emergency | null>(null);

  const from = slots.find((s) => keyOf(s) === fromKey);
  const to = slots.find((s) => keyOf(s) === toKey);
  const amt = Number(amount);
  const needRef = from?.kind === 'account' && from.accountKind === 'reserve';

  useEffect(() => { if (!needRef) setRef(''); }, [needRef]);
  useEffect(() => {
    let alive = true;
    getEmergencies(supabase).then((l) => { if (alive) setEmergency(openEmergency(l)); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  // 緊急狀態中從備用金轉出：依據為空時預填，不覆蓋使用者已輸入的
  useEffect(() => {
    if (needRef && emergency) setRef((r) => (r ? r : emergencyDecisionRef(emergency)));
  }, [needRef, emergency]);
  // 選了相同的位置就清掉「到」
  useEffect(() => { if (fromKey && fromKey === toKey) setToKey(null); }, [fromKey, toKey]);

  const error = from && to && amt > 0 ? validateTransfer(from, to, amt, needRef ? ref : '', snapshot?.main ?? 0) : null;
  const ready = !!from && !!to && amt > 0 && !error;
  const write = ready ? buildTransferWrite(from!, to!, amt, today(), refs, needRef ? ref : undefined) : null;
  const preview = write ? afterTransfer(snapshot, write, refs) : null;
  const mainChanged = !!preview && preview.some((p) => p.label === refs.accounts.find((a) => a.kind === 'main')?.name);
  const shown = preview?.filter((p) => !(mainChanged && p.label === refs.accounts.find((a) => a.kind === 'main')?.name)) ?? [];
  const mainRow = mainChanged ? preview!.find((p) => p.label === refs.accounts.find((a) => a.kind === 'main')?.name) : null;

  const submit = async () => {
    if (!ready || busy || !from || !to) return;
    setBusy(true);
    try {
      const date = draftDate ?? today();
      const { data, error: e } = await supabase.from('fund_transactions').select('occurred_on, seq').eq('occurred_on', date);
      if (e) throw e;
      const seq = nextSeq((data ?? []) as { occurred_on: string; seq: number }[], date);
      const w = buildTransferWrite(from, to, amt, date, refs, needRef ? ref : undefined, seq);
      const saved = await insertTransaction(w.tx, w.lines, undefined, source ?? 'admin');
      toast.success('已記下');
      setFromKey(null); setToKey(null); setAmount(''); setAmtTouched(false); setRef(''); setDraftDate(null);
      onSaved({ txId: saved.id, warning: null });
    } catch (e: any) {
      toast.error(e?.message ?? '寫入失敗');
    } finally { setBusy(false); }
  };

  const chip = (s: (typeof slots)[number], on: boolean, set: (k: string) => void) => (
    <Chip key={keyOf(s)} on={on} onClick={() => set(keyOf(s))}>
      {s.label} <span className="tabular-nums text-xs opacity-70">{fmtAmount(s.balance)}</span>
    </Chip>
  );

  return (
    <div>
      <SectionLabel>從</SectionLabel>
      <div className="flex flex-wrap gap-2">{slots.map((s) => chip(s, fromKey === keyOf(s), setFromKey))}</div>

      <SectionLabel>到</SectionLabel>
      <div className="flex flex-wrap gap-2">
        {slots.filter((s) => keyOf(s) !== fromKey).map((s) => chip(s, toKey === keyOf(s), setToKey))}
      </div>

      <SectionLabel>金額</SectionLabel>
      <input inputMode="numeric" value={amount} placeholder="0" onBlur={() => setAmtTouched(true)}
        aria-invalid={amtTouched && !(Number(amount) > 0)}
        onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))}
        className={`${inputCls} text-2xl py-3 tabular-nums`} />

      {needRef && (
        <>
          <SectionLabel>依據（第幾次會議）</SectionLabel>
          <input value={ref} onChange={(e) => setRef(e.target.value)} className={inputCls} />
        </>
      )}

      {draftDate && (
        <>
          <SectionLabel>日期</SectionLabel>
          <input type="date" value={draftDate} max={today()} onChange={(e) => setDraftDate(e.target.value || today())} className={inputCls} />
          {(() => { const w = backdateWarning(draftDate, lastSettledOn); return w ? <p className="text-xs text-yellow-400 mt-1">⚠ {w}</p> : null; })()}
        </>
      )}

      {error && <p role="alert" className="text-[#FF0055] text-sm mt-3">{error}</p>}

      {preview && (
        <Card className="mt-4">
          <div className="text-sm text-gray-400 mb-2">搬完之後</div>
          {shown.map((p) => (
            <div key={p.label} className="flex justify-between items-center py-1 text-sm">
              <span className="text-gray-300">{p.label}</span>
              <span className="tabular-nums">
                <span className="text-gray-500">{fmtAmount(p.before)} → </span><Amount value={p.after} size="base" />
              </span>
            </div>
          ))}
          {mainRow ? (
            <div className="flex justify-between items-center py-1 text-sm">
              <span className="text-gray-300">{mainRow.label}</span>
              <span className="tabular-nums">
                <span className="text-gray-500">{fmtAmount(mainRow.before)} → </span><Amount value={mainRow.after} size="base" />
              </span>
            </div>
          ) : (
            <div className="flex justify-between py-1 text-sm text-gray-500">
              <span>零用金不變</span><span className="tabular-nums">{fmtAmount(snapshot?.main ?? 0)}</span>
            </div>
          )}
        </Card>
      )}

      <button type="button" disabled={!ready || busy} onClick={submit}
        className="w-full mt-6 py-3 rounded border border-[#00FF41] text-[#00FF41] text-base disabled:opacity-40">
        {busy ? '寫入中...' : '記下'}
      </button>
    </div>
  );
}
