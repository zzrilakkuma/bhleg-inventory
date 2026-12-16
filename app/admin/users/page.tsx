'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { createBrowserClient } from '@supabase/ssr';
import toast from 'react-hot-toast';

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

interface UserProfile {
  id: string;
  email: string;
  name: string;
  is_admin: boolean;
  created_at: string;
  last_sign_in_at: string | null;
}

export default function UsersManagementPage() {
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>('');

  useEffect(() => {
    checkAdminAndLoadUsers();
  }, []);

  const checkAdminAndLoadUsers = async () => {
    const user = (await supabase.auth.getSession()).data.session?.user ?? null; // 瀏覽器本地的 session，不打網路

    if (!user) {
      toast.error('請先登入');
      window.location.href = '/login';
      return;
    }

    setCurrentUserId(user.id);

    const userIsAdmin = user.user_metadata?.is_admin === true;

    if (!userIsAdmin) {
      toast.error('需要管理員權限');
      window.location.href = '/';
      return;
    }

    await loadUsers();
    setLoading(false);
  };

  const loadUsers = async () => {
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      toast.error('Session expired');
      return;
    }

    try {
      const response = await supabase.functions.invoke('list-users', {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      if (response.error) {
        console.error('Error loading users:', response.error);
        toast.error(`載入使用者列表失敗`);
        return;
      }

      if (response.data?.error) {
        console.error('API error:', response.data);
        toast.error(`API 錯誤: ${response.data.error}`);
        return;
      }

      setUsers(response.data?.users || []);
    } catch (err) {
      console.error('Exception loading users:', err);
      toast.error(`載入失敗`);
    }
  };

  const toggleAdmin = async (userId: string, currentStatus: boolean) => {
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      toast.error('Session expired');
      return;
    }

    const action = currentStatus ? 'demote' : 'promote';
    const actionText = currentStatus ? '移除管理員權限' : '授予管理員權限';

    const { error } = await supabase.functions.invoke('manage-admin', {
      body: {
        action,
        targetUserId: userId,
      },
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });

    if (error) {
      console.error('Error toggling admin:', error);
      toast.error(`${actionText}失敗`);
      return;
    }

    toast.success(`已${actionText}`);
    await loadUsers();
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString('zh-TW', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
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
            href="/admin"
            className="inline-block text-sm text-on-surface-variant underline underline-offset-4 hover:text-on-surface transition-colors mb-4"
          >
            ← 返回管理員後台
          </Link>
          <p className="caps">Users</p>
          <h1 className="page-title">使用者管理</h1>
        </header>

        <main>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg text-on-surface font-semibold">使用者列表</h2>
            <span className="num text-sm text-on-surface-variant">
              共 {users.length} 位使用者
            </span>
          </div>

          <ul className="border-t border-outline">
            {users.map((user) => (
              <li key={user.id} className="py-4 border-b border-outline">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-2">
                      <p className="text-on-surface font-medium truncate">{user.name}</p>
                      {user.is_admin && (
                        <span className="px-2 py-0.5 text-xs border border-on-surface text-on-surface font-semibold flex-shrink-0">
                          管理員
                        </span>
                      )}
                      {user.id === currentUserId && (
                        <span className="px-2 py-0.5 text-xs border border-outline text-on-surface-variant flex-shrink-0">
                          你
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-on-surface-variant mb-1 truncate">
                      {user.email}
                    </p>
                    <p className="num text-xs text-on-surface-variant">
                      建立時間：{formatDate(user.created_at)}
                    </p>
                    {user.last_sign_in_at && (
                      <p className="num text-xs text-on-surface-variant">
                        最後登入：{formatDate(user.last_sign_in_at)}
                      </p>
                    )}
                  </div>

                  <button
                    onClick={() => toggleAdmin(user.id, user.is_admin)}
                    disabled={user.id === currentUserId}
                    className="btn-secondary text-sm flex-shrink-0"
                  >
                    {user.id === currentUserId
                      ? '(自己)'
                      : user.is_admin
                      ? '移除權限'
                      : '設為管理員'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </main>
      </div>
    </div>
  );
}
