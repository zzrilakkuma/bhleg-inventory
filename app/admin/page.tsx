'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { createBrowserClient } from '@supabase/ssr';
import toast from 'react-hot-toast';

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export default function AdminPage() {
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkAdminStatus();
  }, []);

  const checkAdminStatus = async () => {
    const user = (await supabase.auth.getSession()).data.session?.user ?? null; // 瀏覽器本地的 session，不打網路

    if (!user) {
      toast.error('請先登入');
      window.location.href = '/login';
      return;
    }

    // Check if user is admin
    const userIsAdmin = user.user_metadata?.is_admin === true;

    if (!userIsAdmin) {
      toast.error('需要管理員權限');
      window.location.href = '/';
      return;
    }

    setLoading(false);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-on-surface-variant">載入中...</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center px-5 md:px-6 py-8">
      <div className="w-full max-w-[480px]">
        <header className="mb-8">
          <Link
            href="/"
            className="inline-block text-sm text-on-surface-variant underline underline-offset-4 hover:text-on-surface transition-colors mb-4"
          >
            ← 返回首頁
          </Link>
          <p className="caps">Admin</p>
          <h1 className="page-title">管理員後台</h1>
        </header>

        <main>
          <nav className="menu">
            <Link href="/admin/users" className="menu-entry">
              <span className="menu-title">使用者管理</span>
              <span className="caps">Users · 管理使用者</span>
            </Link>
            <Link href="/admin/stock-thresholds" className="menu-entry">
              <span className="menu-title">庫存門檻設定</span>
              <span className="caps">Thresholds · 設定門檻</span>
            </Link>
          </nav>
        </main>
      </div>
    </div>
  );
}
