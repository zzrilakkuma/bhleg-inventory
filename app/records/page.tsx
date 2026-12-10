'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { recordsApi } from '@/lib/supabase-client';
import toast from 'react-hot-toast';

export default function RecordsPage() {
  const [records, setRecords] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadRecords();
  }, []);

  const loadRecords = async () => {
    try {
      setLoading(true);
      setError(null);

      // 從 Supabase 讀取所有記錄（包含關聯的物品資料）
      const data = await recordsApi.getAll();
      setRecords(data);
    } catch (err: any) {
      console.error('載入記錄失敗:', err);
      setError(err.message || '載入失敗');
      toast.error('載入記錄失敗');
    } finally {
      setLoading(false);
    }
  };

  // 計算相對時間
  const getRelativeTime = (dateString: string) => {
    const now = new Date().getTime();
    const date = new Date(dateString).getTime();
    const diff = now - date;

    const minutes = Math.floor(diff / (1000 * 60));
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));

    if (minutes < 60) return `${minutes} 分鐘前`;
    if (hours < 24) return `${hours} 小時前`;
    return `${days} 天前`;
  };

  // 格式化完整時間
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleString('zh-TW', {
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

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-5">
        <div className="mb-4 text-center text-error">！{error}</div>
        <button
          onClick={loadRecords}
          className="btn-secondary text-sm"
        >
          重新載入
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col px-5 py-8 md:px-6">
      {/* Header */}
      <header className="mb-8">
        <Link
          href="/"
          className="mb-6 inline-block text-sm text-on-surface-variant transition-colors hover:text-on-surface"
        >
          ← 返回首頁
        </Link>
        <p className="caps">Records</p>
        <h1 className="page-title">最近記錄</h1>
      </header>

      <main className="w-full">
        {/* 記錄列表 */}
        <div className="border-t border-outline">
          {records.length > 0 ? (
            records.map((record) => {
              // 從關聯的 items 物件取得物品資料
              const itemData = record.items;

              return (
                <Link
                  key={record.id}
                  href={`/records/${record.id}`}
                  className="block cursor-pointer border-b border-outline py-4 transition-colors active:bg-surface-container"
                >
                  <div className="mb-1 flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-on-surface">
                        {itemData?.name || `物品 #${record.item_id}`}
                        {record.image_urls && record.image_urls.length > 0 && (
                          <span className="badge-offbook ml-2 align-middle">附圖</span>
                        )}
                      </p>
                    </div>
                    <span className={`num whitespace-nowrap text-lg ${
                      record.type === 'in' ? 'font-bold text-on-surface' : 'text-on-surface-variant'
                    }`}>
                      {record.type === 'in' ? '+' : '−'}{record.quantity} {itemData?.unit || ''}
                    </span>
                  </div>

                  {record.reason && (
                    <p className="mb-1 text-sm text-on-surface-variant">{record.reason}</p>
                  )}

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-y-1 text-xs text-on-surface-variant">
                    <div className="flex items-center gap-2">
                      <span className="num">{formatDate(record.created_at)}</span>
                      <span>·</span>
                      <span className="num">{record.stock_after} {itemData?.unit || ''}</span>
                      <span>·</span>
                      <span className="num">{getRelativeTime(record.created_at)}</span>
                    </div>
                    {record.operator?.name && (
                      <span className="ml-auto">by {record.operator.name}</span>
                    )}
                  </div>
                </Link>
              );
            })
          ) : (
            <div className="border-b border-outline py-12 text-center">
              <p className="text-on-surface">尚無任何記錄</p>
              <p className="mt-2 text-sm text-on-surface-variant">
                開始記錄入庫或出庫後，記錄將會顯示在這裡
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
