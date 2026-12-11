'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { itemsApi, recordsApi } from '@/lib/supabase-client';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { DURATION, EASE_IN, EASE_OUT } from '@/lib/motion';

export default function ItemDetailPage() {
  const params = useParams();
  const router = useRouter();
  const itemId = params.id;

  const [item, setItem] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  useEffect(() => {
    loadItemAndHistory();
  }, [itemId]);

  const loadItemAndHistory = async () => {
    try {
      setLoading(true);
      setError(null);
      const itemData = await itemsApi.getById(Number(itemId));
      setItem(itemData);
      const recordsData = await recordsApi.getByItemId(Number(itemId));
      setHistory(recordsData);
    } catch (err: any) {
      console.error('載入物品資料失敗:', err);
      setError(err.message || '載入失敗');
      toast.error('載入物品資料失敗');
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleString('zh-TW', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  };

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

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-on-surface-variant">載入中...</div>
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-5">
        <div className="mb-4 text-center text-error">！{error || '找不到此物品'}</div>
        <button onClick={() => router.back()} className="text-sm text-on-surface-variant transition-colors hover:text-on-surface">← 返回上一頁</button>
      </div>
    );
  }

  const lastImageRecord = history.find(r => r.image_urls && r.image_urls.length > 0);
  const displayImageUrl = lastImageRecord ? lastImageRecord.image_urls[0] : null;
  const belowThreshold = item.is_regular_item && typeof item.low_stock_threshold === 'number' && item.stock <= item.low_stock_threshold;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col px-5 py-8 md:px-6">
      {/* Lightbox */}
      <AnimatePresence>
        {isLightboxOpen && displayImageUrl && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: DURATION.slow, ease: EASE_OUT } }}
            exit={{ opacity: 0, transition: { duration: DURATION.fast, ease: EASE_IN } }}
            onClick={() => setIsLightboxOpen(false)}
            className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-scrim p-4"
          >
            <img
              src={displayImageUrl}
              className="max-h-full max-w-full border border-on-surface"
              alt={item.name}
            />
            <button className="absolute right-6 top-6 min-h-10 px-2 text-sm text-on-surface">關閉</button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <header className="mb-8">
        <button onClick={() => router.back()} className="mb-6 inline-block text-sm text-on-surface-variant transition-colors hover:text-on-surface">← 返回上一頁</button>
        <p className="caps">Item</p>
        <h1 className="page-title">物品詳情</h1>
      </header>

      <main className="w-full space-y-6">
        {/* 物品基本資訊 */}
        <div className="border border-outline p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <h2 className="mb-2 font-brand text-xl font-bold text-on-surface">
                {item.name}
              </h2>
              {item.is_regular_item && (
                <span className="badge-offbook">常態性備品</span>
              )}
            </div>

            {/* 縮圖區域 */}
            {displayImageUrl && (
              <button
                onClick={() => setIsLightboxOpen(true)}
                className="h-20 w-20 flex-shrink-0 overflow-hidden border border-outline transition-colors hover:border-on-surface"
              >
                <img src={displayImageUrl} alt={item.name} className="h-full w-full object-cover" />
              </button>
            )}
          </div>

          <div className="my-6 grid grid-cols-2 gap-4">
            <div>
              <p className="mb-1 text-xs text-on-surface-variant">類別：</p>
              <p className="font-medium text-on-surface">{item.category}</p>
            </div>
            <div>
              <p className="mb-1 text-xs text-on-surface-variant">單位：</p>
              <p className="font-medium text-on-surface">{item.unit}</p>
            </div>
          </div>

          <div className="mb-4">
            <p className="mb-1 text-xs text-on-surface-variant">目前庫存：</p>
            <p className="num text-3xl font-bold text-on-surface">
              {item.stock} {item.unit}
              {item.stock === 0 && <span className="badge-offbook ml-3 align-middle text-on-surface">無庫存</span>}
            </p>
          </div>

          {item.location && (
            <div className="mb-4">
              <p className="mb-1 text-xs text-on-surface-variant">位置：</p>
              <p className="text-on-surface">{item.location}</p>
            </div>
          )}

          {history.length > 0 && history[0].reason && (
            <div>
              <p className="mb-1 text-xs text-on-surface-variant">最近備註：</p>
              <p className="text-sm text-on-surface">{history[0].reason}</p>
              <p className="num mt-1 text-xs text-on-surface-variant">{getRelativeTime(history[0].created_at)}</p>
            </div>
          )}
        </div>

        {/* 門檻資訊 */}
        {item.is_regular_item && typeof item.low_stock_threshold === 'number' && (
          <div className="border border-outline p-4">
            <p className="mb-1 text-xs text-on-surface-variant">低庫存門檻：</p>
            <p className="num text-lg font-bold text-on-surface">≤ {item.low_stock_threshold} {item.unit}</p>
            {belowThreshold && (
              <div className="caution mt-3">
                <span className="caution-label">注意</span>庫存低於門檻
              </div>
            )}
          </div>
        )}

        {/* 時間資訊 */}
        <div className="grid grid-cols-2 border-y border-outline text-xs">
          <div className="border-r border-outline py-3 pr-3">
            <p className="mb-1 text-on-surface-variant">建立時間：</p>
            <p className="num text-on-surface">{formatDate(item.created_at)}</p>
          </div>
          <div className="py-3 pl-3">
            <p className="mb-1 text-on-surface-variant">最後更新：</p>
            <p className="num text-on-surface">{getRelativeTime(item.updated_at)}</p>
          </div>
        </div>

        {/* 快速操作 */}
        <div className="grid grid-cols-2 gap-3">
          <Link href={`/record-in?itemId=${item.id}`} className="btn-secondary font-semibold">
            + 記錄入庫
          </Link>
          <Link href={`/record-out?itemId=${item.id}`} className="btn-secondary font-semibold">
            − 記錄出庫
          </Link>
        </div>

        {/* 歷史記錄 */}
        <div>
          <p className="caps">History</p>
          <h3 className="page-title mb-3">歷史記錄</h3>
          {history.length > 0 ? (
            <div className="border-t border-outline">
              {history.map((record) => (
                <Link key={record.id} href={`/records/${record.id}`} className="block border-b border-outline py-4 transition-colors active:bg-surface-container">
                  <div className="mb-1 flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <span className={`num text-lg ${record.type === 'in' ? 'font-bold text-on-surface' : 'text-on-surface-variant'}`}>
                        {record.type === 'in' ? '+' : '−'}{record.quantity} {item.unit}
                      </span>
                      {record.image_urls && record.image_urls.length > 0 && <span className="badge-offbook">附圖</span>}
                    </div>
                    <span className="num text-xs text-on-surface-variant">{getRelativeTime(record.created_at)}</span>
                  </div>
                  {record.reason && <p className="mb-1 text-sm text-on-surface">{record.reason}</p>}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-y-1 text-xs text-on-surface-variant">
                    <div className="flex items-center gap-2">
                      <span className="num">{formatDate(record.created_at)}</span>
                      <span>·</span>
                      <span className="num">{record.stock_after} {item.unit}</span>
                    </div>
                    {record.operator?.name && (
                      <span className="ml-auto">by {record.operator.name}</span>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <p className="border-y border-outline py-8 text-center text-on-surface-variant">尚無歷史記錄</p>
          )}
        </div>
      </main>
    </div>
  );
}
