'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { itemsApi, Item } from '@/lib/supabase-client';
import { readView, writeView } from '@/lib/view-cache';

// 類別定義
const CATEGORIES = [
  '廚房',
  '沙龍（日用品）',
  '神室（信仰）',
  '藝廊（展覽）',
  '中央蘭室（成員）',
  '倉庫（maker、硬體）',
];

type SortOption = 'updated' | 'stock';

export default function InventoryPage() {
  const [selectedCategory, setSelectedCategory] = useState(CATEGORIES[0]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showRegularItemsOnly, setShowRegularItemsOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('updated');
  const [allItems, setAllItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);

  // 載入物品列表（從資料庫）
  useEffect(() => {
    loadItems();
  }, []);

  const loadItems = async () => {
    // 上次的清單先顯示，背景再抓新的
    const cached = readView<Item[]>('inventory');
    if (cached) { setAllItems(cached); setLoading(false); }
    try {
      if (!cached) setLoading(true);
      const items = await itemsApi.getAll();
      setAllItems(items);
      writeView('inventory', items);
    } catch (error) {
      console.error('載入物品失敗:', error);
    } finally {
      setLoading(false);
    }
  };

  // 篩選邏輯
  const filteredItems = allItems
    .filter(item => {
      // 類別篩選
      if (item.category !== selectedCategory) return false;

      // 搜尋篩選
      if (searchQuery && !item.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;

      // 常態性備品篩選
      if (showRegularItemsOnly && !item.is_regular_item) {
        return false;
      }

      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'updated') {
        // 按最後更新時間排序（較新的在前）
        const dateA = new Date(a.updated_at || a.created_at || 0).getTime();
        const dateB = new Date(b.updated_at || b.created_at || 0).getTime();
        return dateB - dateA;
      } else {
        // 按庫存量排序（較少的在前）
        return a.stock - b.stock;
      }
    });

  // 計算相對時間
  const getRelativeTime = (dateString: string) => {
    if (!dateString) return '未知';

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

  // 根據門檻判斷庫存狀態
  const getStockStatus = (item: Item) => {
    const { stock, low_stock_threshold } = item;

    // 如果沒有設定門檻，使用預設邏輯
    if (!low_stock_threshold) {
      if (stock === 0) return 'critical'; // 🔴 紅色
      return 'sufficient'; // 🟢 綠色
    }

    // 有設定門檻，檢查是否低於門檻
    if (stock <= low_stock_threshold) return 'critical'; // 🔴 低於門檻
    return 'sufficient'; // 🟢 充足
  };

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
        <p className="caps">Inventory</p>
        <h1 className="page-title">查看庫存</h1>
      </header>

      <main className="w-full space-y-6">
        {/* 搜尋框 */}
        <div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜尋物品名稱..."
            className="field"
          />
        </div>

        {/* 類別篩選 */}
        <div>
          <p className="mb-2 text-xs text-on-surface-variant">類別篩選：</p>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-10 border px-3 text-sm transition-colors ${
                  selectedCategory === cat
                    ? 'border-primary bg-primary font-semibold text-on-primary'
                    : 'border-outline text-on-surface hover:bg-on-surface/8'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* 快速篩選 */}
        <div>
          <button
            onClick={() => setShowRegularItemsOnly(!showRegularItemsOnly)}
            className={`min-h-10 border px-3 text-sm transition-colors ${
              showRegularItemsOnly
                ? 'border-primary bg-primary font-semibold text-on-primary'
                : 'border-outline text-on-surface hover:bg-on-surface/8'
            }`}
          >
            僅顯示常態性備品
          </button>
        </div>

        {/* 排序選項 */}
        <div className="flex items-center gap-2">
          <p className="mr-1 text-xs text-on-surface-variant">排序：</p>
          <button
            onClick={() => setSortBy('updated')}
            className={`min-h-10 border px-3 text-sm transition-colors ${
              sortBy === 'updated'
                ? 'border-primary bg-primary font-semibold text-on-primary'
                : 'border-outline text-on-surface hover:bg-on-surface/8'
            }`}
          >
            最後更新
          </button>
          <button
            onClick={() => setSortBy('stock')}
            className={`min-h-10 border px-3 text-sm transition-colors ${
              sortBy === 'stock'
                ? 'border-primary bg-primary font-semibold text-on-primary'
                : 'border-outline text-on-surface hover:bg-on-surface/8'
            }`}
          >
            庫存量
          </button>
        </div>

        {/* 物品列表 */}
        <div className="border-t border-outline">
          {loading ? (
            <p className="py-8 text-center text-on-surface-variant">載入中...</p>
          ) : filteredItems.length > 0 ? (
            filteredItems.map((item) => {
              const low = getStockStatus(item) === 'critical';
              return (
                <Link
                  key={item.id}
                  href={`/inventory/${item.id}`}
                  className="flex items-start justify-between gap-4 border-b border-outline py-4 transition-colors active:bg-surface-container"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-on-surface">
                      {item.name}
                      {item.is_regular_item && <span className="badge-offbook ml-2 align-middle">常備</span>}
                    </p>
                    {(item as any).last_record?.reason && (
                      <p className="mt-1 line-clamp-1 text-xs text-on-surface-variant">
                        {(item as any).last_record.reason}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-on-surface-variant">
                      {item.category} · <span className="num">{getRelativeTime(item.updated_at || item.created_at)}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className={`num text-on-surface ${low ? 'font-bold' : ''}`}>
                      {item.stock} {item.unit}
                    </span>
                    {low && <span className="badge-offbook text-on-surface">庫存不足</span>}
                  </div>
                </Link>
              );
            })
          ) : (
            <p className="border-b border-outline py-8 text-center text-on-surface-variant">
              {searchQuery ? `找不到「${searchQuery}」` : '此類別暫無物品'}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
