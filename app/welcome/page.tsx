"use client";
/* eslint-disable @next/next/no-img-element */

// 還沒綁成員的帳號（Google 或密碼登入）：從還沒被綁定的成員裡選「我是誰」。已經綁定的直接回首頁。
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase-client';

type Member = { id: number; nickname: string };

export default function WelcomePage() {
  const router = useRouter();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    (async () => {
      const r = await fetch('/api/fund/donate');
      const j = r.ok ? await r.json() : null;
      if (j?.me) { router.replace('/'); return; }
      const { data, error } = await supabase.rpc('unclaimed_fund_members');
      if (error) { setErr('讀不到成員名單，請重新整理'); setMembers([]); return; }
      setMembers(data ?? []);
    })();
  }, [router]);

  const confirm = async () => {
    if (pick == null) return;
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('claim_fund_member', { p_member_id: pick });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    router.replace('/');
  };

  return (
    <div className="flex min-h-screen flex-col items-center px-5 py-12 bg-surface text-on-surface">
      <main className="w-full max-w-[480px] flex flex-col gap-6">
        <header className="flex flex-col items-center text-center">
          <img src="/seal.png" alt="" aria-hidden="true" className="w-16 h-16" />
          <h1 className="font-brand font-bold text-[24px] leading-8 tracking-[0.2em] indent-[0.2em] mt-4">你是哪一位？</h1>
          <p className="text-sm text-on-surface-variant mt-2">選一次就好，之後用 Google 登入會直接認得你。</p>
        </header>

        {members === null && <p className="text-center text-sm text-on-surface-variant">載入中…</p>}
        {members && members.length === 0 && !err && (
          <p className="text-center text-sm text-on-surface-variant">名單上的人都已經選過了。找不到自己的話，請跟會計說。</p>
        )}
        {members && members.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {members.map((m) => (
              <button key={m.id} type="button" onClick={() => setPick(m.id)} aria-pressed={pick === m.id}
                className={`min-h-11 px-2 text-sm border transition-colors duration-150 ${pick === m.id
                  ? 'bg-on-surface text-surface border-on-surface'
                  : 'border-outline text-on-surface hover:bg-on-surface/8'}`}>
                {m.nickname}
              </button>
            ))}
          </div>
        )}

        {err && <p className="error-banner">！{err}</p>}

        <button type="button" disabled={pick == null || busy} onClick={confirm} className="btn-primary w-full">
          {busy ? '確認中…' : pick == null ? '請選一位' : `我是 ${members?.find((m) => m.id === pick)?.nickname}`}
        </button>

        <button type="button" onClick={() => router.replace('/')}
          className="text-sm text-on-surface-variant underline underline-offset-4 hover:text-on-surface py-2">
          先跳過
        </button>
      </main>
    </div>
  );
}
