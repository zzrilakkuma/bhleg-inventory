"use client";

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { supabase } from '@/lib/supabase-client';
import EmergencyBanner from './EmergencyBanner';
import { loadRole, resolveRoleOverride, RoleContext, type FundRole } from '@/lib/fund-v2/role';

const TABS = [
  { href: '/fund-v2', label: '帳', accountantOnly: false },
  { href: '/fund-v2/record', label: '記', accountantOnly: true },
  { href: '/fund-v2/settle', label: '算', accountantOnly: false },
];

export default function FundV2Layout({ children }: { children: React.ReactNode }) {
  const [role, setRole] = useState<FundRole | null>(null);
  const [preview, setPreview] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    let alive = true;
    loadRole(supabase).then((r) => {
      if (!alive) return;
      const o = resolveRoleOverride(window.location.search, process.env.NODE_ENV);
      setPreview(o === 'member');
      setRole(o ?? r);
    }).catch(() => { if (alive) setRole('member'); });
    return () => { alive = false; };
  }, []);

  const tabs = TABS.filter((t) => !t.accountantOnly || role === 'accountant');
  const active = (href: string) => (href === '/fund-v2' ? pathname === href : pathname.startsWith(href));

  return (
    <RoleContext.Provider value={role}>
      <div className="min-h-screen bg-surface text-on-surface md:flex">
        <aside aria-label="側欄" className="hidden md:flex md:flex-col w-40 shrink-0 border-r border-outline p-4 gap-1 sticky top-0 h-screen">
          <Link href="/" className="text-xs text-on-surface-variant hover:text-on-surface mb-4">← 首頁</Link>
          {tabs.map((t) => (
            <Link key={t.href} href={t.href} aria-current={active(t.href) ? 'page' : undefined}
              className={`px-3 py-2 font-brand font-bold text-xl tracking-[0.12em] border-l-2 ${active(t.href) ? 'border-on-surface text-on-surface' : 'border-transparent text-on-surface-variant hover:text-on-surface'}`}>
              {t.label}
            </Link>
          ))}
          <div className="mt-4 flex flex-col gap-1 text-xs">
            <Link href="/fund-v2/stats" aria-current={active('/fund-v2/stats') ? 'page' : undefined} className={`px-3 py-1 ${active('/fund-v2/stats') ? 'text-on-surface underline underline-offset-4' : 'text-on-surface-variant hover:text-on-surface'}`}>統計</Link>
            <Link href="/fund-v2/settings" className="px-3 py-1 text-on-surface-variant hover:text-on-surface">設定</Link>
          </div>
        </aside>
        <main className="flex-1 min-w-0">
          {preview && <div className="border-b border-outline text-on-surface-variant text-xs text-center py-1"><span className="caution-label">注意</span>以參與者身分預覽</div>}
          <EmergencyBanner />
          <div className="mx-auto w-full max-w-[480px] md:max-w-3xl px-5 md:px-6 py-6 pb-24 md:pb-6">{children}</div>
        </main>
        <nav aria-label="主選單" className="md:hidden fixed bottom-0 inset-x-0 z-40 flex border-t border-outline bg-surface pb-[env(safe-area-inset-bottom)]">
          {tabs.map((t) => (
            <Link key={t.href} href={t.href} aria-current={active(t.href) ? 'page' : undefined}
              className={`flex-1 py-3 text-center font-brand font-bold text-lg tracking-[0.2em] indent-[0.2em] border-t-2 -mt-px transition-colors duration-150 active:bg-surface-container ${active(t.href) ? 'border-on-surface text-on-surface' : 'border-transparent text-on-surface-variant'}`}>
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
    </RoleContext.Provider>
  );
}
