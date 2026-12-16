"use client";

// 首頁的「奉納」：任何登入的成員都能登記，送出直接入帳（經 /api/fund/donate 驗證後寫入）。
// 帳號已綁成員時不問「我是」；本月已繳就改顯示感謝牌，可提前繳下個月或幫別人繳。
import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Chip } from '@/app/fund-v2/ui';
import { DURATION, EASE_IN, EASE_OUT } from '@/lib/motion';
import { readView, writeView } from '@/lib/view-cache';
import { MONTHLY_CAP, STANDARD_AMOUNT, monthLabel, monthsLabel, todayISO, type FundHandler, type FundMember } from '@/lib/fund';

const Label = ({ children }: { children: React.ReactNode }) => <div className="text-sm text-on-surface-variant mb-1 mt-4 first:mt-0">{children}</div>;
const WEEK = ['sun.', 'mon.', 'tue.', 'wed.', 'thu.', 'fri.', 'sat.'];
const linkCls = 'py-2 font-semibold text-on-surface underline underline-offset-4';

const shiftMonth = (ym: string, d: number) => {
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(y, m - 1 + d, 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
};

interface Done { months: string[]; amount: number; name: string; yearCount: number; mine: boolean }

export default function DonateCard({ supabase }: { supabase: SupabaseClient }) {
  const reduce = useReducedMotion();
  const today = todayISO();
  const thisMonth = today.slice(0, 7);
  const nextMonth = shiftMonth(thisMonth, 1);
  const monthChoices = [shiftMonth(thisMonth, -1), thisMonth, nextMonth];
  const now = new Date();
  const dateLine = `${now.getMonth() + 1}.${now.getDate()} ${WEEK[now.getDay()]}`;

  const [members, setMembers] = useState<FundMember[]>([]);
  const [handlers, setHandlers] = useState<FundHandler[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  const [me, setMe] = useState<number | null>(null);
  const [proxy, setProxy] = useState(false);          // 幫別人繳
  const [forceForm, setForceForm] = useState(false);  // 本月已繳，但要提前繳
  const [memberId, setMemberId] = useState<number | null>(null);
  const [amount, setAmount] = useState(String(STANDARD_AMOUNT));
  const [months, setMonths] = useState<string[]>([thisMonth]);
  const [method, setMethod] = useState<'transfer' | 'cash'>('transfer');
  const [last5, setLast5] = useState('');
  const [handlerId, setHandlerId] = useState<number | null>(null);
  const [paidMonths, setPaidMonths] = useState<string[]>([]);
  const [paidLoaded, setPaidLoaded] = useState(false);
  const [confirmDup, setConfirmDup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [celebrate, setCelebrate] = useState(false);  // 剛送出：播蓋印動畫

  // 上次的資料先顯示（暫存），背景再抓新的；我已繳的月份跟著同一個回應回來
  const [myMonths, setMyMonths] = useState<string[] | null>(null);
  useEffect(() => {
    type Resp = { members: FundMember[]; handlers: FundHandler[]; me: number | null; myMonths?: string[] };
    const apply = (j: Resp) => {
      setMembers(j.members); setHandlers(j.handlers);
      if (j.me) { setMe(j.me); setMemberId((cur) => cur ?? j.me); }
      if (j.myMonths) setMyMonths(j.myMonths);
      setLoaded(true);
    };
    const cached = readView<Resp>('donate');
    if (cached) apply(cached);
    fetch('/api/fund/donate').then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? '讀取失敗');
      apply(j); writeView('donate', j);
    }).catch((e: Error) => { if (!cached) setLoadErr(e.message); }).finally(() => setLoaded(true));
  }, []);

  const member = members.find((m) => m.id === memberId) ?? null;
  const meMember = members.find((m) => m.id === me) ?? null;
  const askWho = !me || proxy;

  // 換人時帶入他的預設末五碼，並讀他已登記的月份（重複提醒、感謝牌用）
  useEffect(() => {
    setConfirmDup(false);
    setPaidLoaded(false);
    if (!member) { setPaidMonths([]); setPaidLoaded(true); return; }
    setLast5(member.default_last5 ?? '');
    // 自己的月份已經跟著 API 回來了，不用再查
    if (member.id === me && myMonths) { setPaidMonths(myMonths); setPaidLoaded(true); return; }
    supabase.from('fund_donations').select('months').eq('member_id', member.id).then(({ data }) => {
      setPaidMonths((data ?? []).flatMap((x) => (x.months as string[]) ?? []));
      setPaidLoaded(true);
    });
  }, [member, supabase, me, myMonths]);

  const yearCount = new Set(paidMonths.filter((m) => m.startsWith(thisMonth.slice(0, 4)))).size;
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

  // 自己本月已繳 → 感謝牌
  const thanks = !done && !proxy && !forceForm && !!me && memberId === me && paidLoaded && paidMonths.includes(thisMonth);
  const view: 'loading' | 'done' | 'thanks' | 'form' =
    done ? 'done' : !loaded || (me && !paidLoaded && !proxy) ? 'loading' : thanks ? 'thanks' : 'form';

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
      setPaidMonths((p) => [...p, ...j.months]);
      setConfirmDup(false);
      setCelebrate(true);
      const mine = member.id === me;
      // 自己繳到本月：直接換成感謝牌；其他情況（代繳、提前繳、未綁帳號）顯示「已記下」
      if (mine && j.months.includes(thisMonth)) setForceForm(false);
      else setDone({ months: j.months, amount: amt, name: member.nickname, yearCount: j.yearCount, mine });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const reset = (next: { proxy: boolean; force: boolean; month: string; who: number | null }) => {
    setDone(null); setCelebrate(false); setProxy(next.proxy); setForceForm(next.force);
    setMemberId(next.who); setMonths([next.month]); setAmount(String(STANDARD_AMOUNT));
  };
  const backToMine = () => reset({ proxy: false, force: false, month: thisMonth, who: me });
  const payNext = () => reset({ proxy: false, force: true, month: nextMonth, who: me });
  const payForOther = () => reset({ proxy: true, force: false, month: thisMonth, who: null });

  const enter = {
    initial: { opacity: 0 }, animate: { opacity: 1 },
    exit: { opacity: 0, transition: { duration: DURATION.fast, ease: EASE_IN } },
    transition: { duration: DURATION.slow, ease: EASE_OUT },
  };
  // 成功時依序出現：印 → 線 → 字
  const beat = (i: number) => ({
    initial: { opacity: 0, y: reduce || !celebrate ? 0 : 6 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: DURATION.slow, ease: EASE_OUT, delay: celebrate && !reduce ? 0.35 + i * 0.12 : 0 },
  });

  const title = view === 'thanks' || view === 'done' ? '已收到' : '奉納';
  const sub = askWho ? dateLine : `${dateLine} · ${meMember?.nickname ?? ''}${paidLoaded ? ` · 今年已繳 ${yearCount} 個月` : ''}`;

  return (
    <section aria-labelledby="donate-title" className="plate">
      {/* 角落星印：送出成功時像蓋印一樣壓下 */}
      <motion.img key={celebrate ? 'seal-press' : 'seal'} src="/seal.png" alt="" aria-hidden="true" className="plate-seal"
        initial={celebrate && !reduce ? { scale: 1.6, rotate: -14, opacity: 0 } : false}
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 520, damping: 22, mass: 0.7 }} />
      <div className="plate-head relative">
        <p className="caps">Offering · 公基金</p>
        <AnimatePresence mode="wait" initial={false}>
          <motion.h2 key={title} id="donate-title" className="plate-title text-on-surface" {...enter}>{title}</motion.h2>
        </AnimatePresence>
        <p className="text-sm text-on-surface-variant num">{sub}</p>
        {/* 成功時把分隔線從中間點亮 */}
        {celebrate && !reduce && (
          <motion.span aria-hidden="true" className="absolute left-0 right-0 -bottom-px h-px bg-on-surface origin-center"
            initial={{ scaleX: 0, opacity: 1 }} animate={{ scaleX: 1, opacity: [1, 1, 0.35] }}
            transition={{ duration: 0.6, ease: EASE_OUT, delay: 0.15, opacity: { duration: 1.4, times: [0, 0.5, 1], delay: 0.15 } }} />
        )}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {view === 'loading' ? (
          <motion.p key="loading" {...enter} className="py-6 text-center text-sm text-on-surface-variant">讀取中…</motion.p>
        ) : view === 'thanks' ? (
          <motion.div key="thanks" {...enter} className="py-2 flex flex-col items-center text-center gap-3" role="status">
            <motion.p {...beat(0)} className="font-brand font-bold text-[22px] leading-8 tracking-[0.12em] text-on-surface">謝謝你的奉納</motion.p>
            <motion.p {...beat(1)} className="text-sm text-on-surface-variant">{monthLabel(thisMonth)}已經收到了，巢穴這個月也謝謝你。</motion.p>
            <motion.div {...beat(2)} className="mt-2 flex gap-6 text-sm">
              <button type="button" onClick={payNext} className={linkCls}>提前繳{monthLabel(nextMonth)}</button>
              <button type="button" onClick={payForOther} className={linkCls}>幫別人繳</button>
            </motion.div>
          </motion.div>
        ) : view === 'done' && done ? (
          <motion.div key="done" {...enter} className="py-2 flex flex-col items-center text-center gap-3" role="status">
            <motion.p {...beat(0)} className="font-brand font-bold text-[22px] leading-8 tracking-[0.12em] text-on-surface">
              已記下{done.mine ? '' : ` ${done.name} 的`} {monthsLabel(done.months)} <span className="num">{done.amount.toLocaleString()}</span>
            </motion.p>
            <motion.p {...beat(1)} className="text-sm text-on-surface-variant">{done.name} 今年已繳 {done.yearCount} 個月</motion.p>
            <motion.div {...beat(2)} className="mt-2 flex gap-6 text-sm">
              {me && <button type="button" onClick={backToMine} className={linkCls}>回到我的</button>}
              <button type="button" onClick={payForOther} className={linkCls}>{done.mine ? '幫別人繳' : '再記一筆'}</button>
            </motion.div>
          </motion.div>
        ) : (
          <motion.div key={`form-${proxy}`} {...enter}>
            {loadErr && <p role="alert" className="error-banner mb-2">！{loadErr}</p>}

            {askWho && (
              <>
                <Label>{proxy ? '幫誰繳' : '我是'}</Label>
                <select value={memberId ?? ''} onChange={(e) => setMemberId(e.target.value ? Number(e.target.value) : null)} className="field">
                  <option value="">選擇成員</option>
                  {members.filter((m) => !proxy || m.id !== me).map((m) => <option key={m.id} value={m.id}>{m.nickname}{m.real_name ? `（${m.real_name}）` : ''}</option>)}
                </select>
              </>
            )}

            <Label>金額</Label>
            <div className="flex gap-2">
              <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} className="field num font-brand font-bold text-[22px]" aria-label="金額" />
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
            <AnimatePresence mode="wait" initial={false}>
              {method === 'transfer' ? (
                <motion.div key="transfer" {...enter}>
                  <Label>匯款帳號末五碼</Label>
                  <input inputMode="numeric" maxLength={5} value={last5} onChange={(e) => setLast5(e.target.value.replace(/\D/g, ''))} className="field num" aria-label="匯款帳號末五碼" />
                </motion.div>
              ) : (
                <motion.div key="cash" {...enter}>
                  <Label>現金交給誰</Label>
                  <div className="flex flex-wrap gap-2">
                    {handlers.map((h) => <Chip key={h.id} on={handlerId === h.id} onClick={() => setHandlerId(h.id)}>{h.name}</Chip>)}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait" initial={false}>
              <motion.p key={missing.length ? 'missing' : confirmDup ? 'dup' : 'ready'} {...enter} className="mt-5 text-sm min-h-5 text-on-surface-variant">
                {missing.length ? `還缺：${missing.join('、')}`
                  : confirmDup ? `${monthsLabel(dupMonths)}已經登記過，再按一次會再記一筆`
                  : `${proxy || !me ? `${member?.nickname} ` : ''}${monthsLabel(months)}奉納 ${amt.toLocaleString()}，送出直接入帳`}
              </motion.p>
            </AnimatePresence>
            {err && <p role="alert" className="text-sm text-error">！{err}</p>}
            <motion.button type="button" disabled={missing.length > 0 || busy} onClick={submit}
              whileTap={reduce || missing.length > 0 || busy ? undefined : { scale: 0.98 }}
              className="btn-primary w-full mt-2">
              {busy ? <span className="inline-flex items-center gap-1">送出中<Dots reduce={!!reduce} /></span> : confirmDup ? '確定再記一筆' : '送出'}
            </motion.button>
            {me && (proxy || forceForm) && (
              <button type="button" onClick={backToMine} className="mt-3 w-full py-2 text-sm text-on-surface-variant underline underline-offset-4">取消，回到我的</button>
            )}
            {me && !proxy && !forceForm && (
              <button type="button" onClick={payForOther} className="mt-3 w-full py-2 text-sm text-on-surface-variant underline underline-offset-4">幫別人繳</button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

// 送出中的三個點：依序淡入淡出
function Dots({ reduce }: { reduce: boolean }) {
  if (reduce) return <span>…</span>;
  return (
    <span aria-hidden="true" className="inline-flex gap-0.5">
      {[0, 1, 2].map((i) => (
        <motion.span key={i} className="inline-block w-1 h-1 bg-current"
          animate={{ opacity: [0.2, 1, 0.2] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />
      ))}
    </span>
  );
}
