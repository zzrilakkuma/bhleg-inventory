"use client";

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { DURATION, EASE_OUT } from '@/lib/motion';
import { createBrowserClient } from '@supabase/ssr';
import type { User } from '@supabase/supabase-js';
import DonateCard from './DonateCard';

// Initialize the Supabase client.
// Note: We are creating a new client instance here for the page.
const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

// 進場只淡入，不位移、不錯開（DESIGN_DIRECTION › Motion）；減少動態效果由 MotionProvider 處理。
const enter = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  transition: { duration: DURATION.slow, ease: EASE_OUT },
} as const;

const MENU = [
  { href: '/record-in', title: '記錄入庫', sub: 'Inbound · 東西進巢穴' },
  { href: '/record-out', title: '記錄出庫', sub: 'Outbound · 東西拿走用' },
  { href: '/inventory', title: '查看庫存', sub: 'Inventory' },
  { href: '/records', title: '最近記錄', sub: 'Records' },
  { href: '/fund-v2', title: '公基金', sub: 'Fund · 帳與結算' },
];

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const checkUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      setUser(user);
      setIsAdmin(user?.user_metadata?.is_admin === true);
      setLoading(false);
    };

    checkUser();
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = '/login';
  };

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center text-on-surface-variant">
        讀取使用者狀態...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center text-center px-5">
        <p className="text-on-surface-variant mb-4">您尚未登入。</p>
        <Link href="/login" className="btn-primary px-8">
          前往登入頁面
        </Link>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center px-5 md:px-6 py-8">
      <main className="w-full max-w-[480px] flex flex-col gap-8">
        <motion.header {...enter} className="flex flex-col items-center gap-1 text-center">
          <h1 className="font-brand font-bold text-[22px] leading-7 tracking-[0.2em] indent-[0.2em] text-on-surface">巢穴</h1>
          <p className="caps">The Lair · House of Bhleg</p>
          <p className="text-sm text-on-surface-variant max-w-full truncate">
            您好，{user.user_metadata.name || user.email}
            <span aria-hidden="true"> · </span>
            <button onClick={handleLogout} className="underline underline-offset-4 hover:text-on-surface">切換</button>
          </p>
        </motion.header>

        <motion.div {...enter}>
          <DonateCard supabase={supabase} />
        </motion.div>

        <motion.nav {...enter} aria-label="其他功能" className="menu">
          {MENU.map((m) => (
            <Link key={m.href} href={m.href} className="menu-entry">
              <span className="menu-title text-on-surface">{m.title}</span>
              <span className="caps">{m.sub}</span>
            </Link>
          ))}
          {/* 管理員專用連結 */}
          {isAdmin && (
            <Link href="/admin" className="menu-entry">
              <span className="text-sm text-on-surface-variant">管理員後台</span>
            </Link>
          )}
        </motion.nav>
      </main>
    </div>
  );
}
