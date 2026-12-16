"use client";

import { fmtQty as fmt, type InvItem, type Move } from '@/lib/inventory-ai/moves';
import type { MoveCardState } from '@/lib/inventory-ai/cards';

const btn = 'flex-1 !min-h-10 text-sm';

export default function MoveCard({ move: m, item, before, after, short, state, locked, onWrite, onEdit, onSkip }: {
  move: Move; item: InvItem | undefined; before: number; after: number; short: boolean; state: MoveCardState; locked: boolean;
  onWrite: () => void; onEdit: () => void; onSkip: () => void;
}) {
  const name = m.newItem?.name ?? item?.name ?? `物品 #${m.itemId}`;
  const unit = m.newItem?.unit ?? item?.unit ?? '';
  const open = state.status === 'draft' || state.status === 'failed';
  return (
    <div className={`border p-4 ${open && short ? 'border-error' : 'border-outline'}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="caps">{m.type === 'in' ? '入庫' : '出庫'}</p>
        <p className="num text-sm text-on-surface">{m.type === 'in' ? '+' : '−'}{fmt(m.quantity)} {unit}</p>
      </div>
      <p className="mt-1 font-medium text-on-surface">{name}</p>
      {m.newItem && <p className="text-xs text-on-surface-variant">新物品 · {m.newItem.category} · {m.newItem.unit}</p>}
      {m.note && <p className="mt-1 text-sm text-on-surface-variant">備註：{m.note}</p>}

      {state.status === 'written' ? (
        <p className="mt-3 text-sm text-on-surface">已寫入 · 庫存 <span className="num">{fmt(state.stockAfter)}</span> {unit}</p>
      ) : state.status === 'skipped' ? (
        <p className="mt-3 text-sm text-on-surface-variant">已略過</p>
      ) : state.status === 'edited' ? (
        <p className="mt-3 text-sm text-on-surface-variant">已改用表單記錄</p>
      ) : (
        <>
          <p className="num mt-2 text-sm text-on-surface-variant">庫存 {fmt(before)} → {fmt(after)} {unit}</p>
          {short && <p role="alert" className="error-banner mt-2">！庫存不足（現在 {fmt(before)}）</p>}
          {!short && after === 0 && <p className="caution mt-2"><span className="caution-label">注意</span>寫入後歸零</p>}
          {state.status === 'failed' && <p role="alert" className="error-banner mt-2">！{state.error}</p>}
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={onWrite} disabled={locked || short || state.status !== 'draft' && state.status !== 'failed'}
              className={`btn-primary ${btn}`}>{state.status === 'failed' ? '重試寫入' : '寫入'}</button>
            <button type="button" onClick={onEdit} disabled={locked} className={`btn-secondary ${btn}`}>修改</button>
            <button type="button" onClick={onSkip} disabled={locked} className={`btn-secondary ${btn}`}>略過</button>
          </div>
        </>
      )}
      {state.status === 'writing' && <p className="mt-2 text-sm text-on-surface-variant">寫入中...</p>}
    </div>
  );
}
