"use client";

import { useRef, useState } from 'react';
import { supabase } from '@/lib/supabase-client';
import { compressImage } from '@/lib/fund-ai/image';
import { LIMITS, ERR_TOO_LONG, ERR_TOO_MANY_IMAGES, responseErrorText, fetchErrorText } from '@/lib/fund-ai/limits';
import { previewMoves, type InvItem, type Move } from '@/lib/inventory-ai/moves';
import { applyWritten, closedIds, mergeMoves, writeMove, type MoveCardState } from '@/lib/inventory-ai/cards';
import MoveCard from './MoveCard';

type Img = { mediaType: 'image/jpeg'; data: string; bytes: number };
type Bubble = { role: 'user' | 'assistant'; text: string; images?: string[]; notice?: string | null };

const HINT = {
  in: '說說買了或收到什麼，例如：買了 3 箱水',
  out: '說說拿走了什麼，例如：拿走 2 包衛生紙',
} as const;

/** 入庫／出庫頁共用的 AI 對話；兩頁都能記進和出，entry 只決定開場提示。 */
export default function InventoryChat({ entry, onWritten, onEdit }: {
  entry: 'in' | 'out';
  onWritten: () => void;          // 寫入成功後讓頁面重新載入物品與最近紀錄
  onEdit: (m: Move) => void;      // 「修改」：交給頁面改用表單
}) {
  const [history, setHistory] = useState<unknown[]>([]);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [moves, setMoves] = useState<Move[]>([]);
  const [items, setItems] = useState<InvItem[]>([]);
  const [cards, setCards] = useState<Record<string, MoveCardState>>({});
  const [text, setText] = useState('');
  const [images, setImages] = useState<Img[]>([]);
  const [busy, setBusy] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const state = (id: string): MoveCardState => cards[id] ?? { status: 'draft' };
  const isOpen = (id: string) => ['draft', 'failed'].includes(state(id).status);
  const openMoves = moves.filter((m) => isOpen(m.id));
  const preview = new Map(previewMoves(openMoves, items).map((p) => [p.id, p]));
  const writing = Object.values(cards).some((s) => s.status === 'writing');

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
    const body = JSON.stringify({
      history, text: t, images: images.map(({ mediaType, data }) => ({ mediaType, data })), moves: openMoves, closedIds: closedIds(cards),
    });
    if (new Blob([body]).size > LIMITS.maxBodyBytes) { setErr(ERR_TOO_LONG); return; }
    setBusy(true); setErr(null);
    try {
      const res = await fetch('/api/inventory-assistant', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      const r = await res.json().catch(() => null);
      if (!res.ok || !r) { setErr(responseErrorText(res.status, r)); return; }
      setMoves((cur) => mergeMoves(cur, cards, (r.moves ?? []) as Move[]));
      // 伺服器的物品快照較新；本地新建的物品（不在快照裡）保留
      setItems((cur) => {
        const fresh = (r.items ?? []) as InvItem[];
        return [...fresh, ...cur.filter((i) => !fresh.some((f) => f.id === i.id))];
      });
      setBubbles((b) => [...b,
        { role: 'user', text: t, images: images.map((i) => `data:image/jpeg;base64,${i.data}`) },
        { role: 'assistant', text: r.text ?? '', notice: r.notice ?? null }]);
      setHistory(r.messages ?? []);
      setText(''); setImages([]);
    } catch (e) {
      setErr(fetchErrorText(e));
    } finally { setBusy(false); }
  };

  const write = async (m: Move) => {
    if (busy || writing || !isOpen(m.id)) return;
    setCards((c) => ({ ...c, [m.id]: { status: 'writing' } }));
    try {
      const r = await writeMove(supabase, m);
      setItems((cur) => applyWritten(cur, r.itemId, r.stockAfter, m.newItem ?? undefined));
      // 新物品寫入後有了 id：同批其他卡若指向同名新物品，之後由 AI 改用 itemId
      setCards((c) => ({ ...c, [m.id]: { status: 'written', stockAfter: r.stockAfter } }));
      onWritten();
    } catch (e) {
      setCards((c) => ({ ...c, [m.id]: { status: 'failed', error: e instanceof Error ? e.message : String(e) } }));
    }
  };

  const reset = () => {
    setHistory([]); setBubbles([]); setMoves([]); setItems([]); setCards({}); setImages([]); setText(''); setErr(null);
  };

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <button type="button" onClick={reset} disabled={busy || writing} className="btn-secondary text-sm">開新對話</button>
      </div>

      {bubbles.length === 0 && <p className="mb-4 text-sm text-on-surface-variant">{HINT[entry]}。也可以拍照。</p>}
      <div className="mb-4 space-y-3">
        {bubbles.map((b, i) => (
          <div key={i} className={b.role === 'user' ? 'flex justify-end' : ''}>
            <div className={`max-w-[85%] whitespace-pre-wrap break-words px-3 py-2 text-sm ${b.role === 'user'
              ? 'border border-outline bg-surface-container text-on-surface' : 'border-l border-outline text-on-surface'}`}>
              {b.images && b.images.length > 0 && (
                <div className="mb-1 flex gap-1">{b.images.map((src, j) => <img key={j} src={src} alt="" className="h-16 w-16 object-cover" />)}</div>
              )}
              {b.text}
              {b.notice && <p className="caution mt-1"><span className="caution-label">注意</span>{b.notice}</p>}
            </div>
          </div>
        ))}
        {busy && <p className="text-sm text-on-surface-variant">思考中...</p>}
      </div>

      {moves.length > 0 && (
        <div className="mb-4 space-y-3">
          {moves.map((m) => {
            const p = preview.get(m.id);
            return (
              <MoveCard key={m.id} move={m} item={items.find((i) => i.id === m.itemId)} before={p?.before ?? 0} after={p?.after ?? 0}
                short={p?.short ?? false} state={state(m.id)} locked={busy || writing}
                onWrite={() => write(m)} onEdit={() => { setCards((c) => ({ ...c, [m.id]: { status: 'edited' } })); onEdit(m); }} onSkip={() => setCards((c) => ({ ...c, [m.id]: { status: 'skipped' } }))} />
            );
          })}
        </div>
      )}

      {err && <p role="alert" className="error-banner mb-2">！{err}</p>}
      {images.length > 0 && (
        <div className="mb-2 flex gap-2">
          {images.map((im, i) => (
            <div key={i} className="relative">
              <img src={`data:image/jpeg;base64,${im.data}`} alt={`附圖 ${i + 1}`} className="h-16 w-16 border border-outline object-cover" />
              <button type="button" aria-label={`移除附圖 ${i + 1}`} onClick={() => setImages((xs) => xs.filter((_, j) => j !== i))}
                className="absolute -right-2 -top-2 h-6 w-6 border border-outline bg-surface-container text-xs text-on-surface">×</button>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <label className={`flex h-12 w-12 shrink-0 items-center justify-center border border-outline text-lg hover:bg-on-surface/8 ${
          busy || compressing || images.length >= LIMITS.maxImages ? 'pointer-events-none opacity-40' : 'cursor-pointer'}`} aria-label="拍照或選照片">
          📷
          <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple className="hidden"
            onChange={(e) => pickImages(e.target.files)} />
        </label>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder={HINT[entry]} className="field resize-none" />
        <button type="button" onClick={send} disabled={busy || writing || compressing || (!text.trim() && !images.length)}
          className="btn-primary shrink-0 !min-h-12 text-sm">送出</button>
      </div>
    </div>
  );
}
