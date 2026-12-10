"use client";

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { supabase } from '@/lib/supabase-client';
import { insertTransaction } from '@/lib/fund-db';
import { getLatestSnapshot, getOpenPayables, type Refs, type Snapshot } from '@/lib/fund-v2/api';
import { markPayablePaid } from '@/lib/fund-v2/payable';
import { validateDraft, type Draft } from '@/lib/fund-ai/draft';
import { findDuplicates, type PastExpense } from '@/lib/fund-ai/duplicates';
import {
  isOpenCard as isOpen, mergeDrafts, nextCardState, writeDrafts, writeOneDraft, WARN_PAYABLE_GONE, type CardState, type WriteDeps,
} from '@/lib/fund-ai/cards';
import { compressImage } from '@/lib/fund-ai/image';
import { LIMITS, ERR_TOO_LONG, ERR_TOO_MANY_IMAGES, taipeiNow, responseErrorText, fetchErrorText } from '@/lib/fund-ai/limits';
import DraftCard, { type DupHint } from './DraftCard';

type TxPart = { occurred_on: string; amount: number };
type Img = { mediaType: 'image/jpeg'; data: string; bytes: number };
type Bubble = { role: 'user' | 'assistant'; text: string; images?: string[]; notices?: string[] };

const inputCls = 'w-full bg-black border border-[#333333] rounded px-3 py-2 text-white text-base focus:border-[#00FF41] outline-none';
const first = <T,>(x: T | T[] | null | undefined): T | undefined => (Array.isArray(x) ? x[0] : x ?? undefined);

/** page 用：草稿在表單中存檔後，把該卡標成已寫入（同一筆不可再從對話寫入）。 */
export interface ChatPanelHandle { markFormSaved(draftId: string, txId: number, warning: string | null): void }

export default function ChatPanel({ refs, snapshot, lastSettledOn, onSaved, onEdit, editingId, ref }: {
  refs: Refs; snapshot: Snapshot | null; lastSettledOn: string | null; onSaved: () => void; onEdit: (d: Draft) => void;
  editingId: string | null; // 正在表單中編輯的草稿：鎖住它的寫入／編輯，直到表單存檔或離開
  ref?: Ref<ChatPanelHandle>;
}) {
  const [history, setHistory] = useState<unknown[]>([]); // 伺服器回傳的 messages，原封不動送回
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const draftsRef = useRef<Draft[]>([]); // 寫入迴圈輪到某筆時讀最新草稿
  useEffect(() => { draftsRef.current = drafts; }, [drafts]);
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const [text, setText] = useState('');
  const [images, setImages] = useState<Img[]>([]);
  const [busy, setBusy] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [writing, setWriting] = useState(false);
  const writingRef = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [past, setPast] = useState<PastExpense[]>([]);
  const [payables, setPayables] = useState<{ id: number; title: string }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const today = taipeiNow(new Date()).today;

  const loadPayables = useCallback(() => {
    getOpenPayables(supabase).then((ps) => setPayables(ps.map((p: { id: number; title: string }) => ({ id: p.id, title: p.title })))).catch(() => {});
  }, []);
  const loadPast = useCallback(async () => {
    // 重複提醒用（不擋寫入）；讀不到就不提醒
    const r = await supabase.from('fund_expenses')
      .select('transaction_id, vendor, voucher_no, fund_transactions!fund_expenses_transaction_id_fkey!inner(occurred_on, amount)')
      .order('transaction_id', { ascending: false }).limit(300);
    if (r.error) return;
    type Row = { transaction_id: number; vendor: string | null; voucher_no: string | null;
      fund_transactions: TxPart | TxPart[] | null };
    setPast(((r.data ?? []) as unknown as Row[]).map((x) => {
      const t: Partial<TxPart> = first(x.fund_transactions) ?? {};
      return { transaction_id: Number(x.transaction_id), occurred_on: String(t.occurred_on ?? ''), vendor: x.vendor ?? '',
        amount: Math.abs(Number(t.amount ?? 0)), voucher_no: x.voucher_no ?? '' };
    }));
  }, []);
  useEffect(() => { loadPayables(); loadPast(); }, [loadPayables, loadPast]);

  const errorsOf = useCallback((d: Draft) => validateDraft(d, refs, today, snapshot), [refs, today, snapshot]);
  const dupsOf = (d: Draft): DupHint[] => d.kind !== 'expense' ? [] : findDuplicates(d, past).map((x) => {
    const p = past.find((e) => e.transaction_id === x.transactionId)!;
    return { transactionId: x.transactionId, date: p.occurred_on, vendor: p.vendor, amount: p.amount, reason: x.reason };
  });
  const unwritten = drafts.filter((d) => isOpen(cards[d.id]));
  const writable = useMemo(() => drafts.filter((d) => isOpen(cards[d.id]) && !errorsOf(d).length && d.id !== editingId).map((d) => d.id),
    [drafts, cards, errorsOf, editingId]);

  const pickImages = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr(null);
    if (images.length + files.length > LIMITS.maxImages) { setErr(ERR_TOO_MANY_IMAGES); return; }
    setCompressing(true);
    try {
      const out: Img[] = [];
      for (const f of Array.from(files)) out.push(await compressImage(f));
      setImages((xs) => [...xs, ...out].slice(0, LIMITS.maxImages));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setCompressing(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const send = async () => {
    const t = text.trim();
    if (busy || writing || compressing || (!t && !images.length)) return;
    const closedIds = drafts.filter((d) => !isOpen(cards[d.id])).map((d) => d.id);
    const body = JSON.stringify({
      history, text: t, images: images.map(({ mediaType, data }) => ({ mediaType, data })), drafts: unwritten, closedIds,
    });
    if (new Blob([body]).size > LIMITS.maxBodyBytes) { setErr(ERR_TOO_LONG); return; }
    setBusy(true); setErr(null);
    try {
      const res = await fetch('/api/fund-assistant', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      const r = await res.json().catch(() => null); // 平台逾時（504）等回應不是 JSON
      if (!res.ok || !r) { setErr(responseErrorText(res.status, r)); return; }
      // 等回覆期間草稿與卡片都鎖住，這裡的 drafts／cards 仍是最新的
      const m = mergeDrafts(drafts, cards, (r.drafts ?? []) as Draft[]);
      setDrafts(m.drafts); setCards(m.cards);
      setBubbles((b) => [...b,
        { role: 'user', text: t, images: images.map((i) => `data:image/jpeg;base64,${i.data}`) },
        { role: 'assistant', text: r.text ?? '', notices: [...(r.notice ? [r.notice] : []), ...m.notices] }]);
      setHistory(r.messages ?? []);
      setText(''); setImages([]);
    } catch (e) {
      setErr(fetchErrorText(e));
    } finally { setBusy(false); }
  };

  const deps: WriteDeps = {
    refs, today,
    snapshot: () => getLatestSnapshot(supabase),
    seqRows: async (date) => {
      const { data, error } = await supabase.from('fund_transactions').select('occurred_on, seq').eq('occurred_on', date);
      if (error) throw new Error(error.message);
      return (data ?? []) as { occurred_on: string; seq: number }[];
    },
    insert: (w) => insertTransaction(w.tx, w.lines, w.sub, 'ai'),
    payableOpen: async (id) => {
      const { data, error } = await supabase.from('fund_payables').select('status').eq('id', id).maybeSingle();
      if (error) throw new Error(error.message);
      return data?.status === 'open';
    },
    markPaid: (id, txId) => markPayablePaid(supabase, id, txId),
  };

  const write = async (ids: string[]) => {
    const todo = ids.filter((id) => isOpen(cards[id]) && id !== editingId);
    if (writingRef.current || busy || !todo.length) return; // 等 AI 回覆時不寫入，避免回覆覆蓋剛寫入的卡
    writingRef.current = true; setWriting(true);
    try {
      await writeDrafts(todo, { getDraft: (id) => draftsRef.current.find((d) => d.id === id)!, write: (d) => writeOneDraft(d, deps) },
        (id, s) => {
          setCards((c) => (c[id]?.status === 'written' ? c : { ...c, [id]: s }));
          if (s.status === 'written' && s.warning === WARN_PAYABLE_GONE) unlink(id); // 應付已不是 open：自動取消對應
        });
    } finally {
      writingRef.current = false; setWriting(false);
      onSaved(); loadPayables(); loadPast();
    }
  };

  useImperativeHandle(ref, () => ({
    markFormSaved: (id, txId, warning) => {
      setCards((c) => ({ ...c, [id]: nextCardState(c[id] ?? { status: 'draft' }, 'formSaved', { txId, warning }) }));
      loadPayables(); loadPast();
    },
  }), [loadPayables, loadPast]);

  const skip = (id: string) => setCards((c) => ({ ...c, [id]: nextCardState(c[id] ?? { status: 'draft' }, 'skip') }));
  const unlink = (id: string) => setDrafts((ds) => ds.map((d) => (d.id === id && d.kind === 'expense' ? { ...d, payableId: null } : d)));

  const reset = () => {
    setHistory([]); setBubbles([]); setDrafts([]); setCards({}); setImages([]); setText(''); setErr(null); setConfirmReset(false);
  };
  const askReset = () => (unwritten.length ? setConfirmReset(true) : reset());

  return (
    <div>
      <div className="flex justify-end mb-3">
        <button type="button" onClick={askReset} disabled={busy || writing}
          className="px-3 py-1 rounded border border-[#333333] text-sm text-gray-400 disabled:opacity-40">開新對話</button>
      </div>
      {confirmReset && (
        <div role="alert" className="mb-3 rounded border border-yellow-400 p-3 text-sm text-yellow-400">
          還有 {unwritten.length} 筆草稿未寫入，開新對話會清掉。
          <div className="flex gap-2 mt-2">
            <button type="button" onClick={reset} className="px-3 py-1 rounded border border-yellow-400">清掉並開新對話</button>
            <button type="button" onClick={() => setConfirmReset(false)} className="px-3 py-1 rounded border border-[#333333] text-gray-400">取消</button>
          </div>
        </div>
      )}

      {bubbles.length === 0 && (
        <p className="text-sm text-gray-500 mb-4">說一句話或拍張發票，例如「昨天全聯咖啡豆 649 蘭室代墊」。也可以問「沙龍專款還剩多少」。</p>
      )}
      <div className="space-y-3 mb-4">
        {bubbles.map((b, i) => (
          <div key={i} className={b.role === 'user' ? 'flex justify-end' : ''}>
            <div className={`max-w-[85%] rounded px-3 py-2 text-sm whitespace-pre-wrap break-words ${b.role === 'user'
              ? 'bg-[rgba(0,255,65,0.1)] border border-[#00FF41]/40 text-white' : 'border border-[#333333] text-gray-200'}`}>
              {b.images && b.images.length > 0 && (
                <div className="flex gap-1 mb-1">{b.images.map((src, j) => <img key={j} src={src} alt="" className="h-16 w-16 object-cover rounded" />)}</div>
              )}
              {b.text}
              {b.notices?.map((n) => <p key={n} className="mt-1 text-yellow-400">{n}</p>)}
            </div>
          </div>
        ))}
        {busy && <p className="text-sm text-gray-500">思考中...</p>}
      </div>

      {drafts.length > 0 && (
        <div className="space-y-3 mb-4">
          <div className="flex items-center justify-between text-xs text-gray-500">
            <span><span className="text-yellow-400">黃色</span>＝推測，請確認</span>
            {writable.length > 1 && (
              <button type="button" onClick={() => write(writable)} disabled={writing || busy}
                className="px-3 py-1 rounded border border-[#00FF41] text-[#00FF41] text-sm disabled:opacity-40">全部寫入（{writable.length}）</button>
            )}
          </div>
          {drafts.map((d) => (
            <DraftCard key={d.id} draft={d} refs={refs} snapshot={snapshot} lastSettledOn={lastSettledOn} state={cards[d.id] ?? { status: 'draft' }}
              errors={isOpen(cards[d.id]) ? errorsOf(d) : []} dups={isOpen(cards[d.id]) ? dupsOf(d) : []}
              payableTitle={d.kind === 'expense' && d.payableId != null ? payables.find((p) => p.id === d.payableId)?.title ?? null : null}
              locked={busy || writing || d.id === editingId} onWrite={() => write([d.id])} onSkip={() => skip(d.id)} onUnlink={() => unlink(d.id)}
              onEdit={() => { if (!busy && !writingRef.current && d.id !== editingId && isOpen(cards[d.id])) onEdit(d); }} />
          ))}
        </div>
      )}

      {err && <p role="alert" className="text-[#FF0055] text-sm mb-2">{err}</p>}
      {images.length > 0 && (
        <div className="flex gap-2 mb-2">
          {images.map((im, i) => (
            <div key={i} className="relative">
              <img src={`data:image/jpeg;base64,${im.data}`} alt={`附圖 ${i + 1}`} className="h-16 w-16 object-cover rounded border border-[#333333]" />
              <button type="button" aria-label={`移除附圖 ${i + 1}`} onClick={() => setImages((xs) => xs.filter((_, j) => j !== i))}
                className="absolute -top-2 -right-2 h-6 w-6 rounded-full bg-black border border-[#333333] text-xs text-gray-400">×</button>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2 items-end">
        <label className={`shrink-0 h-11 w-11 flex items-center justify-center rounded border border-[#333333] text-lg ${
          busy || compressing || images.length >= LIMITS.maxImages ? 'opacity-40 pointer-events-none' : 'cursor-pointer'}`} aria-label="拍照或選照片">
          📷
          <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple className="hidden"
            onChange={(e) => pickImages(e.target.files)} />
        </label>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="記一筆或問一個問題"
          className={`${inputCls} resize-none`} />
        <button type="button" onClick={send} disabled={busy || writing || compressing || (!text.trim() && !images.length)}
          className="shrink-0 h-11 px-4 rounded border border-[#00FF41] text-[#00FF41] text-sm disabled:opacity-40">送出</button>
      </div>
    </div>
  );
}
