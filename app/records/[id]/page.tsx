'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { recordsApi } from '@/lib/supabase-client';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { DURATION, EASE_IN, EASE_OUT } from '@/lib/motion';

export default function RecordDetailPage() {
  const params = useParams();
  const router = useRouter();
  const recordId = params.id;

  const [record, setRecord] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);

  useEffect(() => {
    loadRecord();
  }, [recordId]);

  const loadRecord = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await recordsApi.getById(Number(recordId));
      setRecord(data);
    } catch (err: any) {
      console.error('載入記錄失敗:', err);
      setError(err.message || '載入失敗');
      toast.error('載入記錄失敗');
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

  if (error || !record) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-5">
        <div className="mb-4 text-center text-error">！{error || '找不到此記錄'}</div>
        <button onClick={() => router.back()} className="text-sm text-on-surface-variant transition-colors hover:text-on-surface">← 返回上一頁</button>
      </div>
    );
  }

  const item = record.items;
  const previousStock = record.type === 'in'
    ? record.stock_after - record.quantity
    : record.stock_after + record.quantity;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col px-5 py-8 md:px-6">
      {/* Lightbox */}
      <AnimatePresence>
        {selectedImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: DURATION.slow, ease: EASE_OUT } }}
            exit={{ opacity: 0, transition: { duration: DURATION.fast, ease: EASE_IN } }}
            onClick={() => setSelectedImage(null)}
            className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-scrim p-4"
          >
            <img
              src={selectedImage}
              className="max-h-full max-w-full border border-on-surface"
              alt="Full size view"
            />
            <button className="absolute right-6 top-6 min-h-10 px-2 text-sm text-on-surface">關閉</button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <header className="mb-8">
        <button onClick={() => router.back()} className="mb-6 inline-block text-sm text-on-surface-variant transition-colors hover:text-on-surface">← 返回上一頁</button>
        <p className="caps">Record</p>
        <h1 className="page-title">記錄詳情</h1>
      </header>

      <main className="w-full space-y-6">
        {/* 交易資訊 */}
        <div className="border border-outline p-5">
          <div className="space-y-3">
            <div>
              <p className="mb-1 text-xs text-on-surface-variant">數量：</p>
              <p className={`num text-3xl ${record.type === 'in' ? 'font-bold text-on-surface' : 'text-on-surface-variant'}`}>
                {record.type === 'in' ? '+' : '−'}{record.quantity} {item?.unit || ''}
              </p>
            </div>
            <div>
              <p className="mb-1 text-xs text-on-surface-variant">時間：</p>
              <p className="num text-on-surface">{formatDate(record.created_at)}</p>
              <p className="num mt-1 text-xs text-on-surface-variant">{getRelativeTime(record.created_at)}</p>
            </div>
            {record.operator?.name && (
              <div>
                <p className="mb-1 text-xs text-on-surface-variant">操作人：</p>
                <p className="text-on-surface">{record.operator.name}</p>
              </div>
            )}
          </div>
        </div>

        {/* 庫存變化 */}
        {item && (
          <div className="border-b border-outline pb-4">
            <p className="mb-3 text-xs text-on-surface-variant">庫存變化：</p>
            <div className="num flex items-center gap-3 text-base">
              <span className="text-on-surface-variant">{previousStock} {item.unit}</span>
              <span className="text-on-surface-variant">→</span>
              <span className={record.type === 'in' ? 'font-bold text-on-surface' : 'text-on-surface-variant'}>
                {record.type === 'in' ? '+' : '−'}{record.quantity}
              </span>
              <span className="text-on-surface-variant">→</span>
              <span className="font-bold text-on-surface">{record.stock_after} {item.unit}</span>
            </div>
          </div>
        )}

        {/* 照片展示 */}
        {record.image_urls && record.image_urls.length > 0 && (
          <div className="border-b border-outline pb-4">
            <p className="mb-3 text-xs text-on-surface-variant">照片：</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {record.image_urls.map((url: string, index: number) => (
                <button
                  key={index}
                  onClick={() => setSelectedImage(url)}
                  className="relative aspect-square overflow-hidden border border-outline transition-colors hover:border-on-surface"
                >
                  <img src={url} alt={`Record image ${index + 1}`} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 關聯物品 */}
        {item && (
          <div className="border-b border-outline pb-4">
            <p className="mb-3 text-xs text-on-surface-variant">關聯物品：</p>
            <div className="mb-4">
              <h3 className="mb-2 font-brand text-xl font-bold text-on-surface">{item.name}</h3>
              <div className="flex items-center gap-2 text-sm text-on-surface-variant">
                <span>{item.category}</span>
                <span>·</span>
                <span>目前庫存：<span className="num">{item.stock} {item.unit}</span></span>
              </div>
            </div>
            <Link href={`/inventory/${item.id}`} className="btn-secondary text-sm">查看物品詳情 →</Link>
          </div>
        )}

        {/* 備註 */}
        {record.reason && (
          <div>
            <p className="mb-2 text-xs text-on-surface-variant">備註：</p>
            <p className="text-sm leading-relaxed text-on-surface">{record.reason}</p>
          </div>
        )}
      </main>
    </div>
  );
}
