"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase-client';
import { insertTransaction, type TxSource } from '@/lib/fund-db';
import { fmtAmount, TAG_GROUP_LABEL, type FundAdvancer, type FundExpense, type FundTag, type FundTemplate } from '@/lib/fund';
import type { Refs } from '@/lib/fund-v2/api';
import { markPayablePaid } from '@/lib/fund-v2/payable';
import { backdateWarning } from '@/lib/fund-v2/ledger';
import { nextSeq } from '@/lib/fund-v2/seq';
import { buildExpenseWrite, ensureMemberAdvancer, expenseImpact, guessTags, pendingRecurring, chipPayableId, chipAction, selectableStorages } from '@/lib/fund-v2/expense';
import type { ExpenseDraft } from '@/lib/fund-ai/draft';
import { effectivePayableId, expenseFormState } from '@/lib/fund-ai/prefill';
import { Chip, SectionLabel } from '../ui';
import { GroupSummarySheet } from './ExpenseSheets';
import { compressImageBlob } from '@/lib/fund-ai/image';
import { removeVoucherPhoto, uploadVoucherPhoto, VOUCHER_MAX_BYTES } from '@/lib/fund-v2/voucher-photo';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const inputCls = 'w-full bg-black border border-[#333333] rounded px-3 py-2 text-white text-base focus:border-[#00FF41] outline-none';

type RecentExpense = FundExpense;

export type FormSaved = { txId: number; warning: string | null };

export default function ExpenseForm({ refs, lastSettledOn, onSaved, draft, source }: {
  refs: Refs; lastSettledOn: string | null; onSaved: (r?: FormSaved) => void; draft?: ExpenseDraft; source?: TxSource;
}) {
  const router = useRouter();
  const searchPayableId = Number(useSearchParams().get('payable')) || null;
  // 草稿只在 mount 時讀（換草稿由 page 以 key 重新掛載）
  const [init] = useState(() => (draft ? expenseFormState(draft, today()) : null));
  // 從草稿帶入：只用草稿的應付（沒有就是沒有），忽略網址殘留的 ?payable；有的話走同一套 ?payable= 流程。
  // 任何改網址的動作（存檔、常用 chip）都會放開草稿，回到網址
  const [fromDraft, setFromDraft] = useState(!!draft);
  const draftPayableId = draft?.payableId ?? null;
  const keepDraftFields = useRef<number | null>(draft?.payableId ?? null); // 該應付的預填不覆寫草稿欄位
  const replaceUrl = (url: string) => { setFromDraft(false); router.replace(url); };
  const urlPayableId = effectivePayableId(fromDraft, draftPayableId, searchPayableId);
  // 標記失敗後脫離該筆應付；只對失敗的那個 payable id 生效，換新的 ?payable 即恢復
  const [detachedFrom, setDetachedFrom] = useState<number | null>(null);
  const payableId = urlPayableId !== null && detachedFrom === urlPayableId ? null : urlPayableId;
  const failedPayables = useRef<Set<number>>(new Set()); // 本頁標記失敗過的應付，chip 不再接上（不隨 ?payable 變動清除）
  const mainAccount = refs.accounts.find((a) => a.kind === 'main') ?? refs.accounts[0];
  const advancers = refs.advancers.filter((a) => a.active);
  // 「誰墊的」：不屬於成員的墊款人（中央蘭室）在前，其他成員收在展開清單；選到還沒有墊款人資料的成員時，存檔才建立
  const orgAdvancers = advancers.filter((a) => a.member_id == null);
  const activeMembers = refs.members.filter((m) => m.active);

  const [amount, setAmount] = useState(init?.amount ?? '');
  const [amtTouched, setAmtTouched] = useState(false);
  const [vendor, setVendor] = useState(init?.vendor ?? '');
  const [description, setDescription] = useState(init?.description ?? '');
  // 錢從哪個存放出；advance = 自己先墊、之後在「算」決定請款（從 from 出）或放棄
  const [from, setFrom] = useState<number | null>(init?.from ?? null);
  const [advance, setAdvance] = useState(init?.advance ?? false);
  const [advancerId, setAdvancerId] = useState<number | null>(init?.advancerId ?? null);
  const [advMemberId, setAdvMemberId] = useState<number | null>(null);
  // 憑證照片：選好先壓縮成 JPEG 放在記憶體，按「記下」才上傳
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  const onPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoBusy(true);
    try {
      const blob = await compressImageBlob(file, VOUCHER_MAX_BYTES);
      setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch (e) { toast.error(e instanceof Error ? e.message : '照片處理失敗'); }
    finally { setPhotoBusy(false); if (photoInput.current) photoInput.current.value = ''; }
  };
  const [showMembers, setShowMembers] = useState(false);
  const [tags, setTags] = useState<string[]>(init?.tags ?? []);
  const [tagsTouched, setTagsTouched] = useState(init?.tagsTouched ?? false);
  const [voucher, setVoucher] = useState(init?.voucher ?? '');
  const [note, setNote] = useState(init?.note ?? '');
  const [date, setDate] = useState(init?.date ?? today());
  const [accountId, setAccountId] = useState<number>(init?.accountId ?? mainAccount?.id ?? 0);
  const storages = useMemo(
    () => selectableStorages(refs.storages, refs.accounts.find((a) => a.id === accountId)),
    [refs.storages, refs.accounts, accountId]);
  const [more, setMore] = useState(init?.more ?? false);
  const [busy, setBusy] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);

  const [recent, setRecent] = useState<RecentExpense[]>([]);
  const [monthExp, setMonthExp] = useState<{ vendor: string | null; occurred_on: string }[]>([]);

  const month = date.slice(0, 7);
  const curMonth = today().slice(0, 7);

  const loadLists = useCallback(async () => {
    // 兩條 FK 指向 fund_transactions，需用 fkey 提示避免 embed 歧義
    const r = await supabase.from('fund_expenses').select('*, fund_transactions!fund_expenses_transaction_id_fkey!inner(occurred_on)')
      .order('transaction_id', { ascending: false }).limit(300);
    if (!r.error) setRecent((r.data ?? []) as RecentExpense[]);
    const [y, m] = curMonth.split('-').map(Number);
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
    // 同上：fkey 提示
    const q = await supabase.from('fund_expenses').select('vendor, fund_transactions!fund_expenses_transaction_id_fkey!inner(occurred_on)')
      .gte('fund_transactions.occurred_on', `${curMonth}-01`).lt('fund_transactions.occurred_on', next);
    if (q.error) toast.error(`常用載入失敗：${q.error.message}`);
    else {
      setMonthExp((q.data ?? []).map((x: any) => {
        const t = Array.isArray(x.fund_transactions) ? x.fund_transactions[0] : x.fund_transactions;
        return { vendor: x.vendor, occurred_on: t.occurred_on };
      }));
    }
  }, [curMonth]);
  useEffect(() => { loadLists(); }, [loadLists]);

  const suggestions = useMemo(() => {
    const seen = new Set<string>(); const out: string[] = [];
    for (const e of recent) if (e.vendor && !seen.has(e.vendor)) { seen.add(e.vendor); out.push(e.vendor); }
    return out;
  }, [recent]);
  // 本月、該範本的 open 應付：點「常用」時改走 ?payable=ID 的既有預填流程（不另開標記已付的路徑）
  const [openPayables, setOpenPayables] = useState<{ id: number; template_id: number | null }[]>([]);
  useEffect(() => {
    let alive = true;
    supabase.from('fund_payables').select('id, template_id').eq('status', 'open').eq('for_month', curMonth)
      .then((r) => { if (alive && !r.error) setOpenPayables((r.data ?? []) as { id: number; template_id: number | null }[]); });
    return () => { alive = false; };
  }, [curMonth, urlPayableId]); // ?payable 變動（含儲存後被清掉）時重讀，避免留下已付的舊項
  const templates = useMemo(() => pendingRecurring(refs.templates, monthExp, curMonth), [refs.templates, monthExp, curMonth]);

  // ?payable=ID：以應付（與其範本）預填
  const [payErr, setPayErr] = useState<string | null>(null);
  const [prefilled, setPrefilled] = useState<number | null>(null);
  const [payableTitle, setPayableTitle] = useState<{ id: number; title: string } | null>(null);
  // 開啟新的 ?payable 時清掉上一筆的失敗狀態（失敗後 URL 被清成 null 時保留紅框直到「知道了」）
  const prevUrlPayable = useRef(urlPayableId);
  useEffect(() => {
    if (prevUrlPayable.current === urlPayableId) return;
    prevUrlPayable.current = urlPayableId;
    if (urlPayableId !== null) { setPayErr(null); setDetachedFrom(null); setPrefilled(null); }
  }, [urlPayableId]);
  useEffect(() => {
    if (!payableId || prefilled === payableId) return;
    setPrefilled(payableId);
    (async () => {
      const { data: p, error } = await supabase.from('fund_payables').select('*').eq('id', payableId).maybeSingle();
      if (error || !p) { toast.error(error?.message ?? '找不到這筆應付'); return; }
      if (p.status !== 'open') { toast.error('這筆應付已處理'); return; }
      const t = p.template_id != null ? refs.templates.find((x) => x.id === p.template_id) : undefined;
      setPayableTitle({ id: p.id, title: p.title ?? t?.name ?? `#${p.id}` });
      if (keepDraftFields.current === p.id) { keepDraftFields.current = null; return; } // 草稿已預填，不覆寫
      const v = p.vendor ?? t?.vendor ?? '';
      setVendor(v); setAmount(String(Math.round(Number(p.amount))));
      setDescription((t?.description ?? p.title ?? '').replace(/N月/g, `${Number(today().slice(5, 7))}月`));
      setTags(guessTags(v, undefined, t)); setTagsTouched(false);
    })();
  }, [payableId, prefilled, refs.templates]);

  const lastWith = useCallback((v: string) => recent.find((e) => e.vendor === v), [recent]);

  const onVendor = (v: string) => {
    setVendor(v);
    if (!tagsTouched) {
      const last = lastWith(v.trim());
      if (last) setTags(guessTags(v, last));
    }
  };

  const applyTemplate = (t: FundTemplate) => {
    const v = t.vendor ?? '';
    setVendor(v);
    setDescription((t.description ?? '').replace(/N月/g, `${Number(curMonth.split('-')[1])}月`));
    setTags(guessTags(v, lastWith(v), t)); setTagsTouched(false);
    if (t.default_amount != null) setAmount(String(t.default_amount));
    if (t.advancer_name) {
      const a = advancers.find((x) => x.name === t.advancer_name);
      if (a) { setAdvance(true); setAdvancerId(a.id); }
    } else if (t.storage_name) {
      const s = selectableStorages(refs.storages).find((x) => x.name === t.storage_name)
        ?? selectableStorages(refs.storages).find((x) => x.name.startsWith(t.storage_name!));
      if (s) { setFrom(s.id); if (!t.advancer_name) { setAdvance(false); setAdvancerId(null); } }
    }
  };

  useEffect(() => {
    if (typeof from === 'number' && !storages.some((x) => x.id === from)) setFrom(null);
  }, [storages, from]);

  // 先墊付：請款明細一律入主科目，科目鎖定為不凍結零用金
  useEffect(() => {
    if (advance && mainAccount && accountId !== mainAccount.id) setAccountId(mainAccount.id);
  }, [advance, accountId, mainAccount]);

  const amt = Number(amount);
  const storage = from != null ? storages.find((s) => s.id === from) : undefined;
  const memberAdvancer = (memberId: number) => advancers.find((a) => a.member_id === memberId);
  const pickedMember = advMemberId != null ? activeMembers.find((m) => m.id === advMemberId) : undefined;
  // id 0 = 成員還沒有墊款人資料，存檔時才建立
  const advancer = useMemo<FundAdvancer | undefined>(() => (!advance ? undefined
    : advancerId != null ? advancers.find((a) => a.id === advancerId)
    : pickedMember ? { id: 0, name: pickedMember.nickname, active: true, sort_order: 0, member_id: pickedMember.id } : undefined),
  [advance, advancerId, advancers, pickedMember]);
  const pickAdvancer = (id: number) => { setAdvancerId(id); setAdvMemberId(null); };
  const pickMember = (memberId: number) => {
    const a = memberAdvancer(memberId);
    if (a) pickAdvancer(a.id); else { setAdvancerId(null); setAdvMemberId(memberId); }
  };
  const isMemberOn = (memberId: number) =>
    advMemberId === memberId || (advancerId != null && memberAdvancer(memberId)?.id === advancerId);
  const ready = amt > 0 && vendor.trim() !== '' && !!storage && (!advance || !!advancer) && !!accountId;

  const preview = useMemo(() => {
    if (!ready) return null;
    const w = buildExpenseWrite({
      amount: amt, vendor: vendor.trim(), description: description.trim(), date, storage, advancer,
      accountId, tags, voucher: voucher.trim(), note, refs,
    });
    return expenseImpact(w, mainAccount?.id);
  }, [ready, amt, vendor, description, date, storage, advancer, accountId, tags, voucher, note, refs, mainAccount?.id]);

  const reset = () => {
    setAmount(''); setAmtTouched(false); setVendor(''); setDescription(''); setFrom(null); setAdvance(false); setAdvancerId(null); setAdvMemberId(null); setPhoto(null); setTags([]);
    setTagsTouched(false); setVoucher(''); setNote(''); setDate(today()); setAccountId(mainAccount?.id ?? 0);
  };

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.from('fund_transactions').select('occurred_on, seq').eq('occurred_on', date);
      if (error) throw error;
      const seq = nextSeq((data ?? []) as { occurred_on: string; seq: number }[], date);
      const adv = advancer && advancer.id === 0 ? await ensureMemberAdvancer(supabase, advancer) : advancer;
      const photoPath = photo ? await uploadVoucherPhoto(supabase, photo.blob, date) : undefined;
      let saved: { id: number };
      try {
        const w = buildExpenseWrite({
          amount: amt, vendor: vendor.trim(), description: description.trim(), date, storage, advancer: adv,
          accountId, tags, voucher: voucher.trim(), note, refs, seq, photoPath,
        });
        saved = await insertTransaction(w.tx, w.lines, w.sub, source ?? 'admin');
      } catch (e) {
        if (photoPath) await removeVoucherPhoto(supabase, photoPath);
        throw e;
      }
      if (payableId) {
        const r = await markPayablePaid(supabase, payableId, saved.id);
        if (!r.ok) {
          setDetachedFrom(payableId);
          failedPayables.current.add(payableId);
          setPayErr(`已記帳（交易 #${saved.id}），但應付 #${payableId} 沒有標記為已付：${r.reason}。請到應付頁手動處理，勿重複記帳。`);
          replaceUrl('/fund-v2/record'); // 避免重新整理後以空白表單再次觸發標記
          reset(); onSaved({ txId: saved.id, warning: `支出已寫入，但應付未標記：${r.reason}` }); loadLists();
          return;
        }
        setOpenPayables((ps) => ps.filter((x) => x.id !== payableId));
        replaceUrl('/fund-v2/record');
      }
      setPayErr(null);
      toast.success('已記下');
      reset(); onSaved({ txId: saved.id, warning: null }); loadLists();
    } catch (e: any) {
      toast.error(e?.message ?? '寫入失敗');
    } finally { setBusy(false); }
  };

  const toggleTag = (name: string) => {
    setTagsTouched(true);
    setTags((t) => (t.includes(name) ? t.filter((x) => x !== name) : [...t, name]));
  };
  const tagGroups = (['space', 'nature', 'item'] as FundTag['group'][]).map((g) => ({
    g, list: refs.tags.filter((t) => t.active && t.group === g),
  })).filter((x) => x.list.length);

  return (
    <div>
      {payErr && <div role="alert" className="mb-4 rounded border border-[#FF0055] p-3 text-sm text-[#FF0055]"><div>{payErr}</div>
        <button type="button" onClick={() => setPayErr(null)} className="mt-2 px-3 py-1 rounded border border-[#FF0055]">知道了</button>
      </div>}
      {templates.length > 0 && (
        <>
          <SectionLabel>常用</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {templates.map((t) => (
              <Chip key={t.id} onClick={() => {
                const pid = chipPayableId(t, openPayables, detachedFrom, payErr !== null, failedPayables.current);
                const act = chipAction(pid, payableId, urlPayableId);
                if (act === 'noop') return; // 已接著這筆應付：不以範本預設覆寫其預填
                applyTemplate(t); // 先套範本（含出款科目／墊款人），再由 ?payable 預填覆寫 vendor／金額／說明／標籤
                if (act === 'attach') replaceUrl(`/fund-v2/record?payable=${pid}`);
                else if (act === 'detach') replaceUrl('/fund-v2/record'); // 這個範本沒有應付：放開網址上的別筆，免得存檔標錯
              }}>
                {t.name}{t.default_amount != null ? ` ${fmtAmount(Number(t.default_amount))}` : ''}
              </Chip>
            ))}
          </div>
        </>
      )}

      <SectionLabel>金額</SectionLabel>
      <input inputMode="numeric" value={amount} placeholder="0" onBlur={() => setAmtTouched(true)}
        aria-invalid={amtTouched && !(Number(amount) > 0)}
        onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))}
        className={`${inputCls} text-2xl py-3 tabular-nums`} />

      <SectionLabel>付給誰</SectionLabel>
      <input list="fund-vendor-list" value={vendor} onChange={(e) => onVendor(e.target.value)}
        placeholder="店家或對象" className={inputCls} />
      <datalist id="fund-vendor-list">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>

      <SectionLabel>買了什麼</SectionLabel>
      <input value={description} onChange={(e) => setDescription(e.target.value)}
        placeholder="品項說明，例如：衛生紙、洗碗精" className={inputCls} />

      <SectionLabel>錢從哪裡出</SectionLabel>
      <div className="flex flex-wrap gap-2">
        {storages.map((s) => <Chip key={s.id} on={from === s.id} onClick={() => setFrom(s.id)}>{s.name}</Chip>)}
      </div>
      <label className="flex items-center gap-3 mt-3 py-2 text-base text-gray-200">
        <input type="checkbox" checked={advance} onChange={(e) => { setAdvance(e.target.checked); setAdvMemberId(null); setAdvancerId(e.target.checked && orgAdvancers.length === 1 ? orgAdvancers[0].id : null); }}
          className="w-5 h-5 accent-[#00FF41]" />
        我先墊的，之後在「算」決定要不要請款
      </label>
      {advance && (
        <div className="mt-2 ml-2 pl-3 border-l-2 border-[#333333]">
          <div className="text-xs text-gray-500 mb-2">誰墊的</div>
          <div className="flex flex-wrap gap-2">
            {orgAdvancers.map((a) => <Chip key={a.id} on={advancerId === a.id} onClick={() => pickAdvancer(a.id)}>{a.name}</Chip>)}
            {!showMembers && pickedMember && <Chip on onClick={() => setShowMembers(true)}>{pickedMember.nickname}</Chip>}
            {!showMembers && !pickedMember && advancer?.member_id != null && <Chip on onClick={() => setShowMembers(true)}>{advancer.name}</Chip>}
          </div>
          <button type="button" onClick={() => setShowMembers((v) => !v)} className="mt-3 py-2 text-sm text-gray-300">
            {showMembers ? '▾' : '▸'} 其他成員
          </button>
          {showMembers && (
            <div className="flex flex-wrap gap-2">
              {activeMembers.map((m) => <Chip key={m.id} on={isMemberOn(m.id)} onClick={() => pickMember(m.id)}>{m.nickname}</Chip>)}
            </div>
          )}
          <div className="text-xs text-gray-500 mt-2">先不算進支出。請款時從上面選的存放付出；放棄就永遠不算</div>
        </div>
      )}

      <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more}
        className="w-full mt-5 py-3 px-3 rounded border border-[#333333] text-left text-base text-gray-300 hover:border-[#00FF41]">
        {more ? '▾' : '▸'} 更多：標籤、憑證、備註、日期、科目
      </button>
      {more && (
        <div className="mt-2">
          {tagGroups.map(({ g, list }) => (
            <div key={g}>
              <SectionLabel>標籤・{TAG_GROUP_LABEL[g]}</SectionLabel>
              <div className="flex flex-wrap gap-2">
                {list.map((t) => <Chip key={t.id} on={tags.includes(t.name)} onClick={() => toggleTag(t.name)}>{t.name}</Chip>)}
              </div>
            </div>
          ))}
          <SectionLabel>憑證（發票號碼等）</SectionLabel>
          <div className="flex gap-2">
            <input value={voucher} onChange={(e) => setVoucher(e.target.value)} placeholder="發票號碼，或拍照" className={inputCls} />
            <button type="button" onClick={() => photoInput.current?.click()} disabled={photoBusy} aria-label="拍憑證照片"
              className="shrink-0 px-4 rounded border border-[#333333] text-xl hover:border-[#00FF41] disabled:opacity-40">📷</button>
            <input ref={photoInput} type="file" accept="image/*" capture="environment" className="hidden"
              onChange={(e) => onPhoto(e.target.files?.[0])} />
          </div>
          {photoBusy && <p className="text-xs text-gray-500 mt-2">處理照片中...</p>}
          {photo && (
            <div className="flex items-center gap-3 mt-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- 本機預覽的 blob URL */}
              <img src={photo.url} alt="憑證照片預覽" className="w-20 h-20 object-cover rounded border border-[#333333]" />
              <button type="button" onClick={() => photoInput.current?.click()} className="py-2 text-sm text-gray-300 underline underline-offset-4">重拍</button>
              <button type="button" onClick={() => setPhoto(null)} className="py-2 text-sm text-gray-400 underline underline-offset-4">移除</button>
            </div>
          )}
          <SectionLabel>備註</SectionLabel>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className={inputCls} />
          <SectionLabel>日期</SectionLabel>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value || today())} className={inputCls} />
          {(() => { const w = backdateWarning(date, lastSettledOn); return w ? <p className="text-xs text-yellow-400 mt-1">{w}</p> : null; })()}
          <SectionLabel>科目</SectionLabel>
          {advance ? (
            <div className="text-xs text-gray-500">代墊請款一律入不凍結零用金</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {refs.accounts.filter((a) => a.active && a.kind !== 'reserve').map((a) => (
                <Chip key={a.id} on={accountId === a.id} onClick={() => setAccountId(a.id)}>{a.name}</Chip>
              ))}
            </div>
          )}
          <div className="flex gap-4 mt-5 text-sm">
            <button type="button" onClick={() => setGroupOpen(true)} className="text-gray-400 underline underline-offset-4">小組彙整</button>
          </div>
        </div>
      )}

      <div className="mt-6 text-sm text-gray-400 min-h-5">
        {preview === null ? '' : advance
          ? '之後請款：先不算進支出'
          : preview === 0 ? '本筆對不凍結零用金：0' : `本筆對不凍結零用金：−${fmtAmount(Math.abs(preview))}`}
      </div>
      {payableId !== null && payableTitle?.id === payableId && <p className="mt-2 text-xs text-gray-500">存檔後會把應付「{payableTitle.title}」標記為已付</p>}
      <button type="button" disabled={!ready || busy || !!payErr} onClick={submit}
        className="w-full mt-2 py-3 rounded border border-[#00FF41] text-[#00FF41] text-base disabled:opacity-40">
        {busy ? '寫入中...' : '記下'}
      </button>

      <GroupSummarySheet open={groupOpen} onClose={() => setGroupOpen(false)} refs={refs} onDone={onSaved} />
    </div>
  );
}
