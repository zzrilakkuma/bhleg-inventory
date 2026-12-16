'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { createBrowserClient } from '@supabase/ssr';
import { itemsApi } from '@/lib/supabase-client';
import toast from 'react-hot-toast';

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

interface Item {
  id: number;
  name: string;
  unit: string;
  stock: number;
  category: string;
  is_regular_item: boolean;
  low_stock_threshold?: number;
  updated_at: string;
}

export default function StockThresholdsPage() {
  const [loading, setLoading] = useState(true);
  const [regularItems, setRegularItems] = useState<Item[]>([]);
  const [thresholds, setThresholds] = useState<{ [key: number]: string }>({});
  const [saving, setSaving] = useState<{ [key: number]: boolean }>({});

  useEffect(() => {
    checkAdminAndLoadItems();
  }, []);

  const checkAdminAndLoadItems = async () => {
    const user = (await supabase.auth.getSession()).data.session?.user ?? null; // 瀏覽器本地的 session，不打網路

    if (!user) {
      toast.error('請先登入');
      window.location.href = '/login';
      return;
    }

    const userIsAdmin = user.user_metadata?.is_admin === true;

    if (!userIsAdmin) {
      toast.error('需要管理員權限');
      window.location.href = '/';
      return;
    }

    loadRegularItems();
  };

  const loadRegularItems = async () => {
    try {
      setLoading(true);

      // 從 Supabase 載入所有物品
      const allItems = await itemsApi.getAll();

      // 只取常態性備品
      const regular = allItems.filter((item: Item) => item.is_regular_item === true);

      setRegularItems(regular);

      // 初始化門檻值
      const initialThresholds: { [key: number]: string } = {};
      regular.forEach((item: Item) => {
        initialThresholds[item.id] = item.low_stock_threshold?.toString() || '';
      });
      setThresholds(initialThresholds);
    } catch (err: any) {
      console.error('載入物品失敗:', err);
      toast.error('載入物品失敗');
    } finally {
      setLoading(false);
    }
  };

  const handleThresholdChange = (itemId: number, value: string) => {
    setThresholds(prev => ({
      ...prev,
      [itemId]: value,
    }));
  };

  const saveThreshold = async (itemId: number) => {
    const thresholdValue = thresholds[itemId];

    try {
      setSaving(prev => ({ ...prev, [itemId]: true }));

      let thresholdNumber: number | undefined = undefined;

      if (thresholdValue !== '') {
        const numericValue = parseFloat(thresholdValue);

        if (isNaN(numericValue) || numericValue < 0) {
          toast.error('請輸入有效的數字');
          return;
        }

        thresholdNumber = numericValue;
      }

      // 更新 Supabase 中的物品
      await itemsApi.update(itemId, {
        low_stock_threshold: thresholdNumber,
      });

      if (thresholdNumber === undefined) {
        toast.success('已移除門檻設定');
      } else {
        toast.success('門檻設定已儲存');
      }

      // 重新載入物品列表
      await loadRegularItems();
    } catch (err: any) {
      console.error('儲存失敗:', err);
      toast.error(err.message || '儲存失敗');
    } finally {
      setSaving(prev => ({ ...prev, [itemId]: false }));
    }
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
          <p className="caps">Thresholds</p>
          <h1 className="page-title">庫存門檻設定</h1>
        </header>

        <main>
          {regularItems.length === 0 ? (
            <div className="p-12 text-center border border-outline">
              <p className="text-on-surface-variant">目前沒有常態性備品</p>
              <p className="text-sm text-on-surface-variant mt-2">
                在新增物品時勾選「常態性備品」即可在此設定門檻
              </p>
            </div>
          ) : (
            <div>
              <div className="mb-3">
                <h2 className="text-lg text-on-surface font-semibold mb-1">常態性備品列表</h2>
                <p className="num text-sm text-on-surface-variant">
                  共 {regularItems.length} 項常態性備品
                </p>
              </div>

              <ul className="border-t border-outline">
                {regularItems.map((item) => (
                  <li key={item.id} className="py-4 border-b border-outline">
                    <div className="flex items-start justify-between gap-4 mb-3">
                      <div className="flex-1">
                        <p className="text-on-surface font-medium">{item.name}</p>
                        <p className="num text-sm text-on-surface-variant mt-1">
                          目前庫存：{item.stock} {item.unit}
                        </p>
                      </div>
                      {item.low_stock_threshold !== undefined && (
                        <span className="num px-2 py-0.5 text-xs border border-outline text-on-surface-variant flex-shrink-0">
                          門檻：{item.low_stock_threshold}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex-1 flex items-center gap-2">
                        <label className="text-sm text-on-surface-variant whitespace-nowrap">
                          低庫存門檻：
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={thresholds[item.id] || ''}
                          onChange={(e) => handleThresholdChange(item.id, e.target.value)}
                          placeholder="未設定"
                          className="field num w-24 text-sm"
                        />
                        <span className="text-sm text-on-surface-variant">{item.unit}</span>
                      </div>

                      <button
                        onClick={() => saveThreshold(item.id)}
                        disabled={saving[item.id]}
                        className="btn-secondary text-sm"
                      >
                        {saving[item.id] ? '儲存中...' : '儲存'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
