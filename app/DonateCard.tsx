"use client";

// 首頁的「繳奉納」：任何登入的成員都能登記，送出直接入帳（經 /api/fund/donate 驗證後寫入）。
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Chip } from '@/app/fund-v2/ui';
import Seal from '@/components/Seal';
import { DURATION, EASE_IN, EASE_OUT } from '@/lib/motion';
import { MONTHLY_CAP, STANDARD_AMOUNT, monthLabel, monthsLabel, todayISO, type FundHandler, type FundMember } from '@/lib/fund';

const inputCls = 'field';
const Label = ({ children }: { children: React.ReactNode }) => <div className="text-sm text-on-surface-variant mb-1 mt-4 first:mt-0">{children}</div>;

const shiftMonth = (ym: string, d: number) => {
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(y, m - 1 + d, 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
};

interface Done { months: string[]; amount: number; name: string; yearCount: number }

export default function DonateCard({ supabase }: { supabase: SupabaseClient }) {
  const today = todayISO();
  const thisMonth = today.slice(0, 7);
  const monthChoices = [shiftMonth(thisMonth, -1), thisMonth, shiftMonth(thisMonth, 1)];

  const [members, setMembers] = useState<FundMember[]>([]);
  const [handlers, setHandlers] = useState<FundHandler[]>([]);
  const [loadErr, setLoadErr] = useState('');
  const [memberId, setMemberId] = useState<number | null>(null);
  const [amount, setAmount] = useState(String(STANDARD_AMOUNT));
  const [months, setMonths] = useState<string[]>([thisMonth]);
  const [method, setMethod] = useState<'transfer' | 'cash'>('transfer');
  const [last5, setLast5] = useState('');
  const [handlerId, setHandlerId] = useState<number | null>(null);
  const [paidMonths, setPaidMonths] = useState<string[]>([]);
  const [confirmDup, setConfirmDup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<Done | null>(null);

  useEffect(() => {
    fetch('/api/fund/donate').then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? '讀取失敗');
      setMembers(j.members); setHandlers(j.handlers);
      if (j.me) setMemberId(j.me);
    }).catch((e: Error) => setLoadErr(e.message));
  }, []);

  const member = members.find((m) => m.id === memberId) ?? null;

  // 換人時帶入他的預設末五碼，並讀他已登記的月份（重複提醒用）
  useEffect(() => {
    setConfirmDup(false);
    if (!member) { setPaidMonths([]); return; }
    setLast5(member.default_last5 ?? '');
    supabase.from('fund_donations').select('months').eq('member_id', member.id).then(({ data }) => {
      setPaidMonths((data ?? []).flatMap((d) => (d.months as string[]) ?? []));
    });
  }, [member, supabase]);

  const amt = Number(amount.replace(/,/g, ''));
  const dupMonths = months.filter((m) => paidMonths.includes(m));
  const missing = useMemo(() => {
    const out: string[] = [];
    if (!member) out.push('是誰');
    if (!(amt > 0)) out.push('金額');
    if (!months.length) out.push('月份');
    if (method === 'transfer' && !/^\d{5}$/.test(last5)) out.push('末五碼');
    if (method === 'cash' && !handlerId) out.push('交給誰');
    return out;
  }, [member, amt, months, method, last5, handlerId]);
  const overCap = months.length > 0 && amt / months.length > MONTHLY_CAP;

  const toggleMonth = (m: string) => { setConfirmDup(false); setMonths((ms) => ms.includes(m) ? ms.filter((x) => x !== m) : [...ms, m].sort()); };

  const submit = async () => {
    if (missing.length || busy || !member) return;
    if (dupMonths.length && !confirmDup) { setConfirmDup(true); return; }
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/fund/donate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          memberId: member.id, date: today, paymentMethod: method, amount: amt, months, allocations: [],
          last5: method === 'transfer' ? last5 : undefined, handlerId: method === 'cash' ? handlerId : undefined,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? '送出失敗');
      setDone({ months: j.months, amount: amt, name: member.nickname, yearCount: j.yearCount });
      setPaidMonths((p) => [...p, ...j.months]);
      setConfirmDup(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const again = () => { setDone(null); setMonths([]); };

  return (
    <section aria-labelledby="donate-title" className="plate">
      <Seal />
      <div className="plate-head">
        <p className="caps">Offering · 公基金</p>
        <h2 id="donate-title" className="plate-title text-on-surface">繳奉納</h2>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        {done ? (
          <motion.div key="done" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: DURATION.fast, ease: EASE_IN } }}
            transition={{ duration: DURATION.slow, ease: EASE_OUT }} className="py-4 flex flex-col items-center text-center gap-2" role="status">
            <p className="font-brand font-bold text-[22px] leading-7 tracking-[0.12em] text-on-surface">已記下 {monthsLabel(done.months)} 奉納 <span className="num">{done.amount.toLocaleString()}</span></p>
            <p className="text-sm text-on-surface-variant">{done.name} 今年已繳 {done.yearCount} 個月</p>
            <button type="button" onClick={again} className="mt-2 py-2 text-sm font-semibold text-on-surface underline underline-offset-4">再記一筆</button>
          </motion.div>
        ) : (
          <motion.div key="form" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: DURATION.fast, ease: EASE_IN } }}
            transition={{ duration: DURATION.slow, ease: EASE_OUT }}>
            {loadErr && <p role="alert" className="error-banner mb-2">！{loadErr}</p>}

            <Label>我是</Label>
            <select value={memberId ?? ''} onChange={(e) => setMemberId(e.target.value ? Number(e.target.value) : null)} className={inputCls}>
              <option value="">選擇成員</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.nickname}{m.real_name ? `（${m.real_name}）` : ''}</option>)}
            </select>

            <Label>金額</Label>
            <div className="flex gap-2">
              <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} className={`${inputCls} num font-brand font-bold text-[22px]`} aria-label="金額" />
              <Chip on={amt === STANDARD_AMOUNT * Math.max(months.length, 1)} onClick={() => setAmount(String(STANDARD_AMOUNT * Math.max(months.length, 1)))}>
                {(STANDARD_AMOUNT * Math.max(months.length, 1)).toLocaleString()}
              </Chip>
            </div>
            {overCap && <p className="caution mt-2"><span className="caution-label">注意</span>平均每月超過 {MONTHLY_CAP.toLocaleString()}（章程上限），確定沒打錯嗎？</p>}

            <Label>哪幾個月</Label>
            <div className="flex flex-wrap gap-2">
              {monthChoices.map((m) => (
                <Chip key={m} on={months.includes(m)} onClick={() => toggleMonth(m)}>
                  {monthLabel(m)}{paidMonths.includes(m) ? ' ✓已繳' : ''}
                </Chip>
              ))}
            </div>

            <Label>怎麼繳</Label>
            <div className="flex gap-2">
              <Chip on={method === 'transfer'} onClick={() => setMethod('transfer')}>匯款</Chip>
              <Chip on={method === 'cash'} onClick={() => setMethod('cash')}>現金</Chip>
            </div>
            {method === 'transfer' ? (
              <>
                <Label>匯款帳號末五碼</Label>
                <input inputMode="numeric" maxLength={5} value={last5} onChange={(e) => setLast5(e.target.value.replace(/\D/g, ''))} className={`${inputCls} num`} aria-label="匯款帳號末五碼" />
              </>
            ) : (
              <>
                <Label>現金交給誰</Label>
                <div className="flex flex-wrap gap-2">
                  {handlers.map((h) => <Chip key={h.id} on={handlerId === h.id} onClick={() => setHandlerId(h.id)}>{h.name}</Chip>)}
                </div>
              </>
            )}

            <p className="mt-5 text-sm min-h-5 text-on-surface-variant">
              {missing.length ? `還缺：${missing.join('、')}`
                : confirmDup ? `${monthsLabel(dupMonths)}已經登記過，再按一次會再記一筆`
                : `${member?.nickname} ${monthsLabel(months)}奉納 ${amt.toLocaleString()}，送出直接入帳`}
            </p>
            {err && <p role="alert" className="text-sm text-error">！{err}</p>}
            <button type="button" disabled={missing.length > 0 || busy} onClick={submit}
              className="btn-primary w-full mt-2">
              {busy ? '送出中...' : confirmDup ? '確定再記一筆' : '送出'}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
