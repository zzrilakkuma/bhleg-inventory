"use client";

import { useState } from 'react';
import type { Refs, Snapshot } from '@/lib/fund-v2/api';
import Seal from '@/components/Seal';
import { Amount } from '../ui';

// 帳頁的告示牌：零用金餘額最大，右上角星印。
export default function BalanceCard({ snap, refs }: { snap: Snapshot; refs: Refs | null }) {
  const [open, setOpen] = useState(false);
  const accounts = refs?.accounts ?? [];
  const storages = refs?.storages ?? [];
  const reserve = accounts.filter((a) => a.kind === 'reserve').reduce((s, a) => s + (snap.accounts[a.id] ?? 0), 0);
  const specials = accounts.filter((a) => (a.kind === 'group' || a.kind === 'special') && (snap.accounts[a.id] ?? 0) !== 0);
  const stos = storages.filter((s) => (snap.storages[s.id] ?? 0) !== 0);
  const line = (label: string, v: number) => (
    <div className="flex justify-between items-baseline gap-3"><span className="text-xs text-on-surface-variant">{label}</span><Amount value={v} size="sm" /></div>
  );

  return (
    <section className="plate mb-8" aria-label="零用金">
      <Seal />
      <div className="plate-head">
        <p className="caps">Petty cash</p>
        <div className="text-sm text-on-surface-variant">不凍結零用金</div>
        <div><Amount value={snap.main} size="xl" /></div>
      </div>
      <div className="md:grid md:grid-cols-2 md:gap-6">
        <div className="space-y-1">
          {line('小結', snap.total)}
          {line('凍存（緊急＋前瞻）', reserve)}
        </div>
        <div className="hidden md:block space-y-1">
          {storages.filter((s) => s.name.includes('郵局') || s.name.includes('現金')).map((s) => (
            <div key={s.id}>{line(s.name, snap.storages[s.id] ?? 0)}</div>
          ))}
        </div>
      </div>
      <button type="button" onClick={() => setOpen(!open)} className="self-center text-xs text-on-surface-variant hover:text-on-surface py-1 underline underline-offset-4">
        {open ? '▾ 收合' : '▸ 展開：各專款、存放位置'}
      </button>
      {open && (
        <div className="grid gap-x-6 gap-y-1 md:grid-cols-2 border-t border-outline pt-3">
          <div className="space-y-1">
            {specials.length === 0 && <div className="text-xs text-on-surface-variant">無專款餘額</div>}
            {specials.map((a) => <div key={a.id}>{line(a.name, snap.accounts[a.id] ?? 0)}</div>)}
          </div>
          <div className="space-y-1">
            {stos.map((s) => <div key={s.id}>{line(s.name, snap.storages[s.id] ?? 0)}</div>)}
          </div>
        </div>
      )}
    </section>
  );
}
