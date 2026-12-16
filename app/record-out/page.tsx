'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { itemsApi, recordsApi, uploadImages } from '@/lib/supabase-client';
import toast from 'react-hot-toast';
import InventoryChat from '@/app/inventory/chat/InventoryChat';
import type { Move } from '@/lib/inventory-ai/moves';

function RecordOutForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const itemIdFromUrl = searchParams.get('itemId');

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [quantity, setQuantity] = useState(searchParams.get('quantity') ?? '');
  const [note, setNote] = useState(searchParams.get('note') ?? '');
  const [mode, setMode] = useState<'form' | 'chat'>('form');
  const [chatSeen, setChatSeen] = useState(false); // 開過對話後保持掛載，切回表單不會清掉對話
  const [images, setImages] = useState<string[]>([]);
  const [allItems, setAllItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [recentRecords, setRecentRecords] = useState<any[]>([]);
  const [showRecentRecords, setShowRecentRecords] = useState(true);

  // 載入物品列表和最近記錄
  useEffect(() => {
    loadItems();
    loadRecentRecords();
  }, []);

  // 如果 URL 中有 itemId，自動選擇該物品
  useEffect(() => {
    if (itemIdFromUrl && allItems.length > 0) {
      const item = allItems.find(i => i.id === Number(itemIdFromUrl));
      if (item) {
        setSelectedItem(item);
      }
    }
  }, [itemIdFromUrl, allItems]);

  // silent：重新載入時不顯示「載入中」，否則整頁換掉、對話會被清掉
  const loadItems = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const items = await itemsApi.getAll();
      setAllItems(items);
    } catch (err: any) {
      console.error('載入物品列表失敗:', err);
      toast.error('載入物品列表失敗');
    } finally {
      setLoading(false);
    }
  };

  const loadRecentRecords = async () => {
    try {
      const records = await recordsApi.getRecentOut(3);
      setRecentRecords(records);
    } catch (err: any) {
      console.error('載入最近記錄失敗:', err);
    }
  };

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

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    if (images.length + files.length > 5) {
      toast.error('最多只能上傳 5 張照片');
      return;
    }

    Array.from(files).forEach((file) => {
      if (file.size > 5 * 1024 * 1024) {
        toast.error(`${file.name} 檔案過大，請選擇小於 5MB 的圖片`);
        return;
      }

      const reader = new FileReader();
      reader.onload = (event) => {
        const result = event.target?.result as string;
        setImages((prev) => [...prev, result]);
      };
      reader.readAsDataURL(file);
    });
  };

  const removeImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
  };

  const filteredItems = allItems.filter(item =>
    item.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleSubmit = async () => {
    if (!selectedItem || !quantity) {
      toast.error('請選擇物品並輸入數量');
      return;
    }

    const outQuantity = Number(quantity);

    if (isNaN(outQuantity) || outQuantity <= 0) {
      toast.error('請輸入有效的數量');
      return;
    }

    const newStock = selectedItem.stock - outQuantity;

    // 檢查庫存是否足夠
    if (newStock < 0) {
      toast.error(`庫存不足！目前庫存：${selectedItem.stock} ${selectedItem.unit}，無法出庫 ${outQuantity} ${selectedItem.unit}`);
      return;
    }

    // 庫存即將歸零的警告
    if (newStock === 0) {
      toast(`注意：此操作將使「${selectedItem.name}」庫存歸零`, {
        duration: 4000,
        style: {
          background: 'var(--md-sys-color-surface-container)',
          color: 'var(--md-sys-color-on-surface)',
          border: '1px solid var(--md-sys-color-on-surface)',
          borderRadius: 0,
        },
      });
    }

    try {
      setSubmitting(true);

      // 處理圖片上傳
      let imageUrls: string[] = [];
      if (images.length > 0) {
        toast.loading('正在上傳圖片...', { id: 'uploading' });
        imageUrls = await uploadImages('record-images', images);
        toast.dismiss('uploading');
      }

      // 建立出庫記錄（API 會自動更新庫存並檢查庫存是否足夠）
      await recordsApi.create({
        item_id: selectedItem.id,
        type: 'out',
        quantity: outQuantity,
        reason: note || '出庫',
        image_urls: imageUrls,
      } as any);

      toast.success(`成功記錄出庫：${selectedItem.name} -${quantity} ${selectedItem.unit}`);

      // 清空表單
      setSearchQuery('');
      setSelectedItem(null);
      setQuantity('');
      setNote('');
      setImages([]);

      // 重新載入物品列表和最近記錄
      await loadItems(true);
      await loadRecentRecords();
    } catch (err: any) {
      console.error('出庫失敗:', err);
      toast.error(err.message || '出庫失敗');
    } finally {
      setSubmitting(false);
    }
  };

  // 對話卡片的「修改」：同類型直接填進本頁表單；另一類型或新物品換到對應頁面
  const editFromChat = (m: Move) => {
    if (m.newItem) {
      router.push(`/items/new?name=${encodeURIComponent(m.newItem.name)}&returnTo=/record-out`);
      return;
    }
    if (m.type !== 'out') {
      router.push(`/record-in?itemId=${m.itemId}&quantity=${m.quantity}&note=${encodeURIComponent(m.note ?? '')}`);
      return;
    }
    setSelectedItem(allItems.find((i) => i.id === m.itemId) ?? null);
    setSearchQuery('');
    setQuantity(String(m.quantity));
    setNote(m.note ?? '');
    setMode('form');
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-on-surface-variant">載入中...</div>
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
        <p className="caps">Outbound</p>
        <h1 className="page-title">記錄出庫</h1>
      </header>

      <div className="mb-6 flex gap-2">
        {([['form', '表單'], ['chat', '對話']] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={mode === k} onClick={() => { setMode(k); if (k === 'chat') setChatSeen(true); }}
            className={`min-h-10 flex-1 border text-sm transition-colors duration-150 ${mode === k
              ? 'border-primary bg-primary font-semibold text-on-primary' : 'border-outline text-on-surface hover:bg-on-surface/8 active:bg-surface-container'}`}>
            {label}
          </button>
        ))}
      </div>
      {chatSeen && (
        <div hidden={mode !== 'chat'}>
          <InventoryChat entry="out" onWritten={() => { loadItems(true); loadRecentRecords(); }} onEdit={editFromChat} />
        </div>
      )}

      <main hidden={mode !== 'form'} className="w-full space-y-6">
        {/* 搜尋物品 */}
        <div>
          <label className="mb-2 block text-sm text-on-surface-variant">搜尋物品：</label>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="輸入物品名稱..."
            className="field"
          />
        </div>

        {/* 搜尋結果 */}
        {searchQuery && (
          <div className="space-y-2">
            <p className="text-xs text-on-surface-variant">搜尋結果：</p>
            <div className="max-h-64 overflow-y-auto border-t border-outline">
              {filteredItems.length > 0 ? (
                filteredItems.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setSelectedItem(item);
                      setSearchQuery('');
                    }}
                    className="w-full border-b border-outline px-1 py-3 text-left transition-colors hover:bg-on-surface/8 active:bg-surface-container"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-medium text-on-surface">{item.name}</p>
                      <p className="num shrink-0 text-xs text-on-surface-variant">
                        目前庫存：{item.stock} {item.unit}
                      </p>
                    </div>
                  </button>
                ))
              ) : (
                <div className="w-full border-b border-outline py-4 text-center">
                  <p className="text-on-surface-variant">找不到「{searchQuery}」</p>
                  <Link
                    href={`/items/new?name=${encodeURIComponent(searchQuery)}&returnTo=/record-out`}
                    className="mt-2 inline-block text-sm text-on-surface underline"
                  >
                    + 新增此物品
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 最近出庫記錄 */}
        {!searchQuery && !selectedItem && recentRecords.length > 0 && (
          <div className="border border-outline">
            <button
              onClick={() => setShowRecentRecords(!showRecentRecords)}
              className="flex min-h-12 w-full items-center justify-between px-4 transition-colors hover:bg-on-surface/8"
            >
              <div className="flex items-center gap-3">
                <span className="text-sm text-on-surface">最近出庫</span>
                <span className="num text-xs text-on-surface-variant">({recentRecords.length})</span>
              </div>
              <span className="text-sm text-on-surface-variant">
                {showRecentRecords ? '▲' : '▼'}
              </span>
            </button>

            {showRecentRecords && (
              <div className="border-t border-outline px-4">
                {recentRecords.map((record: any) => (
                  <Link
                    key={record.id}
                    href={`/inventory/${record.item_id}`}
                    className="block border-b border-outline-variant py-3 transition-colors last:border-b-0 active:bg-surface-container"
                  >
                    <div className="mb-1 flex items-start justify-between">
                      <p className="flex-1 font-medium text-on-surface">{record.items?.name}</p>
                      <span className="num ml-2 text-xs text-on-surface-variant">
                        {getRelativeTime(record.created_at)}
                      </span>
                    </div>
                    <div className="mb-1 flex items-baseline gap-2">
                      <span className="num text-sm text-on-surface-variant">
                        −{record.quantity} {record.items?.unit}
                      </span>
                      <span className="num text-xs text-on-surface-variant">
                        → {record.stock_after} {record.items?.unit}
                      </span>
                    </div>
                    {record.reason && (
                      <p className="line-clamp-1 text-xs text-on-surface-variant">
                        {record.reason}
                      </p>
                    )}
                    {record.operator?.name && (
                      <p className="mt-1 text-xs text-on-surface-variant">
                        {record.operator.name}
                      </p>
                    )}
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 已選擇的物品 */}
        {selectedItem && (
          <div className="border border-on-surface p-4">
            <p className="mb-2 text-xs text-on-surface-variant">已選擇：</p>
            <p className="font-brand text-lg font-bold text-on-surface">{selectedItem.name}</p>
            <p className="num mt-1 text-xs text-on-surface-variant">
              目前庫存：{selectedItem.stock} {selectedItem.unit}
            </p>
          </div>
        )}

        {/* 輸入數量 */}
        {selectedItem && (
          <>
            <div>
              <label className="mb-3 block text-sm text-on-surface-variant">
                出庫數量：
              </label>
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => {
                      const current = parseFloat(quantity) || 0;
                      const newValue = Math.max(0, current - 0.5);
                      setQuantity(newValue.toString());
                    }}
                    aria-label="減少"
                    className="flex h-16 w-16 items-center justify-center border border-outline transition-colors hover:bg-on-surface/8 active:bg-surface-container"
                  >
                    <span className="text-2xl font-bold text-on-surface">−</span>
                  </button>

                  <div className="flex-1">
                    <input
                      type="number"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      placeholder="0"
                      min="0"
                      step="0.5"
                      className="field num h-16 text-center text-2xl font-bold"
                    />
                  </div>

                  <button
                    onClick={() => {
                      const current = parseFloat(quantity) || 0;
                      const newValue = current + 0.5;
                      setQuantity(newValue.toString());
                    }}
                    aria-label="增加"
                    className="flex h-16 w-16 items-center justify-center border border-outline transition-colors hover:bg-on-surface/8 active:bg-surface-container"
                  >
                    <span className="text-2xl font-bold text-on-surface">+</span>
                  </button>
                </div>
                <div className="text-center">
                  <span className="text-sm text-on-surface-variant">{selectedItem.unit}</span>
                </div>
                {/* 庫存提示 */}
                {quantity && (
                  selectedItem.stock - Number(quantity) < 0 ? (
                    <p className="text-center text-xs text-error">
                      ！出庫後庫存：<span className="num ml-2">{selectedItem.stock - Number(quantity)} {selectedItem.unit}</span>
                    </p>
                  ) : selectedItem.stock - Number(quantity) === 0 ? (
                    <div className="caution text-center text-xs">
                      <span className="caution-label">注意</span>出庫後庫存：<span className="num ml-2">{selectedItem.stock - Number(quantity)} {selectedItem.unit}</span>
                    </div>
                  ) : (
                    <p className="text-center text-xs text-on-surface-variant">
                      出庫後庫存：<span className="num ml-2 text-on-surface">{selectedItem.stock - Number(quantity)} {selectedItem.unit}</span>
                    </p>
                  )
                )}
              </div>
            </div>

            {/* 備註 */}
            <div>
              <label className="mb-2 block text-sm text-on-surface-variant">
                備註（選填）：
              </label>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="例如：使用目的、領用人等..."
                rows={3}
                className="field resize-none text-sm"
              />
            </div>

            {/* 上傳照片 */}
            <div>
              <label className="mb-2 block text-sm text-on-surface-variant">
                上傳照片（選填，最多 5 張）：
              </label>

              {images.length > 0 && (
                <div className="mb-3 grid grid-cols-3 gap-2">
                  {images.map((image, index) => (
                    <div key={index} className="relative aspect-square">
                      <img
                        src={image}
                        alt={`預覽 ${index + 1}`}
                        className="h-full w-full border border-outline object-cover"
                      />
                      <button
                        onClick={() => removeImage(index)}
                        aria-label="移除照片"
                        className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center border border-outline bg-surface-container text-xs text-on-surface transition-colors hover:bg-surface-container-high"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {images.length < 5 && (
                <label className="block w-full cursor-pointer border border-dashed border-outline p-4 transition-colors hover:border-on-surface">
                  <div className="text-center">
                    <span className="text-sm text-on-surface-variant">點擊上傳照片</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </div>
                </label>
              )}
            </div>

            {/* 送出按鈕 */}
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="btn-primary w-full"
            >
              {submitting ? '處理中...' : '確認送出'}
            </button>
          </>
        )}
      </main>
    </div>
  );
}

export default function RecordOutPage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-on-surface-variant">載入中...</div>
      </div>
    }>
      <RecordOutForm />
    </Suspense>
  );
}
