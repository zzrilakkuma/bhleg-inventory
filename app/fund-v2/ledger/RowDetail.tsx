"use client";

import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { formatSnapshot, SUBTYPE_LABEL } from '@/lib/fund';
import { updateTransaction, deleteTransaction } from '@/lib/fund-db';
import type { LedgerRow, Refs } from '@/lib/fund-v2/api';
import { buildEditPatch, dateOf, deleteErrorText } from '@/lib/fund-v2/ledger';
import { Chip } from '../ui';
import { supabase } from '@/lib/supabase-client';
import { compressImageBlob } from '@/lib/fund-ai/image';
import { removeVoucherPhoto, uploadVoucherPhoto, voucherPhotoUrl, VOUCHER_MAX_BYTES } from '@/lib/fund-v2/voucher-photo';

const CLAIM_LABEL: Record<string, string> = { unclaimed: '待請款', claimed: '已請款', waived: '放棄請款' };

export default function RowDetail({ row, refs, isAccountant, onChanged }: {
  row: LedgerRow; refs: Refs | null; isAccountant: boolean; onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(row.title);
  const [occurredOn, setOccurredOn] = useState(dateOf(row));
  const [note, setNote] = useState(row.note ?? '');
  const [comment, setComment] = useState(row.comment ?? '');
  const [busy, setBusy] = useState(false);
  // 支出的憑證照片：展開時才去讀路徑與簽名網址
  const isExpense = row.type === 'expense';
  const [photo, setPhoto] = useState<{ path: string; url: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!isExpense) return;
    let alive = true;
    (async () => {
      const { data, error } = await supabase.from('fund_expenses').select('photo_path').eq('transaction_id', row.id).maybeSingle();
      if (error || !data?.photo_path) return;
      const url = await voucherPhotoUrl(supabase, data.photo_path);
      if (alive) setPhoto({ path: data.photo_path, url });
    })().catch((e) => console.warn('讀取憑證照片失敗', e));
    return () => { alive = false; };
  }, [isExpense, row.id]);
  const addPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoBusy(true);
    let path: string | null = null;
    try {
      const blob = await compressImageBlob(file, VOUCHER_MAX_BYTES);
      path = await uploadVoucherPhoto(supabase, blob, dateOf(row));
      const { data, error } = await supabase.from('fund_expenses').update({ photo_path: path })
        .eq('transaction_id', row.id).select('transaction_id');
      if (error || !data?.length) throw new Error(error?.message ?? '找不到這筆支出');
      const old = photo?.path;
      setPhoto({ path, url: await voucherPhotoUrl(supabase, path) });
      path = null;
      if (old) await removeVoucherPhoto(supabase, old);
      toast.success('已存憑證照片');
    } catch (e) {
      if (path) await removeVoucherPhoto(supabase, path);
      toast.error(e instanceof Error ? e.message : '照片上傳失敗');
    } finally { setPhotoBusy(false); if (photoInput.current) photoInput.current.value = ''; }
  };

  const structural = ['settlement', 'opening', 'reset', 'group_summary'].includes(row.type);
  const snapText = formatSnapshot({ accounts: row.accounts, storages: row.storages, total: row.total }, refs?.accounts ?? [], refs?.storages ?? []);

  const save = async () => {
    setBusy(true);
    try {
      await updateTransaction(row.id, buildEditPatch(
        { title: row.title, date: dateOf(row), note: row.note ?? '', comment: row.comment ?? '' },
        { title, date: occurredOn, note, comment },
      ));
      toast.success('已更新');
      setEditing(false);
      onChanged();
    } catch (e) { toast.error(String((e as Error).message ?? e)); } finally { setBusy(false); }
  };
  const del = async () => {
    const extra = row.type === 'expense_claim' ? '\n刪除後，這筆請款涵蓋的代墊會回到待請款。' : '';
    if (!window.confirm(`確定刪除「${row.title.split('\n')[0]}」？此操作無法復原。${extra}`)) return;
    setBusy(true);
    try {
      await deleteTransaction(row.id);
      if (photo) await removeVoucherPhoto(supabase, photo.path);
      toast.success('已刪除'); onChanged();
    }
    catch (e) { toast.error(deleteErrorText(e)); } finally { setBusy(false); }
  };

  const inp = 'w-full bg-black border border-[#333333] rounded px-2 py-2 text-sm text-white';
  return (
    <div className="bg-[#111111] border-t border-[#222222] px-3 py-3 text-sm space-y-2">
      <div className="flex flex-wrap gap-2 text-xs text-gray-400 items-center">
        <span>{SUBTYPE_LABEL[row.type]}</span>
        {row.vendor && <span>｜{row.vendor}</span>}
        {row.voucher && <span>｜憑證 {row.voucher}</span>}
        {row.claim_status && row.claim_status !== 'none' && (
          <span className="px-2 py-0.5 rounded border border-amber-500/50 text-amber-400">{CLAIM_LABEL[row.claim_status] ?? row.claim_status}</span>
        )}
      </div>
      {row.tags && row.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">{row.tags.map((t) => <span key={t} className="text-xs text-[#00FF41]">#{t}</span>)}</div>
      )}
      {!editing && (
        <>
          {row.title.includes('\n') && <div className="whitespace-pre-wrap text-gray-300">{row.title}</div>}
          {row.note && <div className="text-gray-300 whitespace-pre-wrap">備註：{row.note}</div>}
          {row.comment && <div className="text-gray-400 whitespace-pre-wrap">說明：{row.comment}</div>}
          {row.date_note && <div className="text-gray-500 text-xs">{row.date_note}</div>}
        </>
      )}
      {isExpense && (photo || isAccountant) && (
        <div className="flex items-center gap-3">
          {photo && (
            <a href={photo.url} target="_blank" rel="noreferrer" aria-label="開啟憑證照片">
              {/* eslint-disable-next-line @next/next/no-img-element -- Supabase 簽名網址 */}
              <img src={photo.url} alt="憑證照片" className="w-20 h-20 object-cover rounded border border-[#333333]" />
            </a>
          )}
          {isAccountant && (
            <>
              <button type="button" disabled={photoBusy} onClick={() => photoInput.current?.click()}
                className="py-2 text-sm text-gray-300 underline underline-offset-4 disabled:opacity-40">
                {photoBusy ? '上傳中...' : photo ? '換照片' : '📷 補憑證照片'}
              </button>
              <input ref={photoInput} type="file" accept="image/*" capture="environment" className="hidden"
                onChange={(e) => addPhoto(e.target.files?.[0])} />
            </>
          )}
        </div>
      )}
      <pre className="text-xs text-gray-400 whitespace-pre-wrap font-mono tabular-nums">{snapText}</pre>
      {isAccountant && !structural && !editing && (
        <div className="flex gap-2 pt-1">
          <Chip onClick={() => setEditing(true)}>編輯</Chip>
          <button type="button" disabled={busy} onClick={del}
            className="px-3 py-2 rounded border border-[#FF0055]/50 text-[#FF0055] text-sm disabled:opacity-50">刪除</button>
        </div>
      )}
      {isAccountant && !structural && editing && (
        <div className="space-y-2">
          <label className="block text-xs text-gray-500">標題<textarea className={inp} rows={2} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="block text-xs text-gray-500">發生日<input type="date" className={inp} value={occurredOn} onChange={(e) => setOccurredOn(e.target.value)} /></label>
          <label className="block text-xs text-gray-500">備註<input className={inp} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <label className="block text-xs text-gray-500">說明<input className={inp} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
          <div className="flex gap-2">
            <button type="button" disabled={busy || !title.trim()} onClick={save}
              className="px-4 py-2 rounded border border-[#00FF41] text-[#00FF41] text-sm disabled:opacity-50">儲存</button>
            <Chip onClick={() => setEditing(false)}>取消</Chip>
          </div>
        </div>
      )}
    </div>
  );
}
