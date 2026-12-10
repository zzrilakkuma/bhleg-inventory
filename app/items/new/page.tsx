'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { itemsApi, recordsApi, uploadImages } from '@/lib/supabase-client';

// 類別定義
const CATEGORIES = [
  '廚房',
  '沙龍（日用品）',
  '神室（信仰）',
  '藝廊（展覽）',
  '中央蘭室（成員）',
  '倉庫（maker、硬體）',
];

// 常用單位
const COMMON_UNITS = [
  '瓶', '包', '罐', '個',
  '串', '組', 'kg', 'L',
];

function NewItemForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // 從 URL 取得預填資料
  const prefilledName = searchParams.get('name') || '';
  const returnTo = searchParams.get('returnTo') || '/';

  const [name, setName] = useState(prefilledName);
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState('');
  const [initialStock, setInitialStock] = useState('1');
  const [isRegularItem, setIsRegularItem] = useState(false);
  const [note, setNote] = useState('');
  const [images, setImages] = useState<string[]>([]);

  // 處理圖片上傳
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    // 限制最多 5 張照片
    if (images.length + files.length > 5) {
      toast.error('最多只能上傳 5 張照片');
      return;
    }

    Array.from(files).forEach((file) => {
      // 限制檔案大小 5MB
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

  // 移除圖片
  const removeImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    // 驗證必填欄位
    if (!name.trim()) {
      toast.error('請輸入物品名稱');
      return;
    }
    if (!category) {
      toast.error('請選擇類別');
      return;
    }
    if (!unit.trim()) {
      toast.error('請輸入單位');
      return;
    }

    try {
      // 如果有圖片，先處理上傳
      let imageUrls: string[] = [];
      if (images.length > 0) {
        toast.loading('正在上傳圖片...', { id: 'uploading' });
        imageUrls = await uploadImages('record-images', images);
        toast.dismiss('uploading');
      }

      // 建立新物品
      const newItem = await itemsApi.create({
        name,
        category,
        unit,
        stock: 0, 
        is_regular_item: isRegularItem,
        notes: note || undefined,
      });

      // 如果初始庫存大於 0，建立初始入庫記錄（包含圖片連結）
      if (Number(initialStock) > 0) {
        await recordsApi.create({
          item_id: newItem.id,
          type: 'in',
          quantity: Number(initialStock),
          reason: note || '初始建立',
          image_urls: imageUrls, // 這裡將圖片連結存入紀錄
        } as any);
      }

      toast.success(`成功新增物品：${name}`);

      // 返回上一頁或指定頁面
      router.push(returnTo);
    } catch (error) {
      console.error('新增物品失敗:', error);
      toast.error('新增物品失敗，請稍後再試');
    }
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col px-5 py-8 md:px-6">
      {/* Header */}
      <header className="mb-8">
        <Link
          href={returnTo}
          className="mb-6 inline-block text-sm text-on-surface-variant transition-colors hover:text-on-surface"
        >
          ← 返回
        </Link>
        <p className="caps">New Item</p>
        <h1 className="page-title">新增物品</h1>
      </header>

      <main className="w-full space-y-6">
        {/* 物品名稱 */}
        <div>
          <label className="mb-2 block text-sm text-on-surface-variant">
            物品名稱：<span className="text-on-surface">*</span>
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：醬油（龜甲萬 500ml）"
            className="field"
          />
        </div>

        {/* 類別選擇 */}
        <div>
          <label className="mb-3 block text-sm text-on-surface-variant">
            類別：<span className="text-on-surface">*</span>
          </label>
          <div className="space-y-2">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`min-h-12 w-full border px-4 text-left transition-colors ${
                  category === cat
                    ? 'border-primary bg-primary font-semibold text-on-primary'
                    : 'border-outline text-on-surface hover:bg-on-surface/8'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span>{cat}</span>
                  {category === cat && (
                    <span className="text-sm">✓</span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* 初始庫存 */}
        <div>
          <label className="mb-3 block text-sm text-on-surface-variant">
            初始庫存：
          </label>
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              {/* 減少按鈕 */}
              <button
                onClick={() => {
                  const current = parseFloat(initialStock) || 0;
                  const newValue = Math.max(0, current - 0.5);
                  setInitialStock(newValue.toString());
                }}
                aria-label="減少"
                className="flex h-16 w-16 items-center justify-center border border-outline transition-colors hover:bg-on-surface/8 active:bg-surface-container"
              >
                <span className="text-2xl font-bold text-on-surface">−</span>
              </button>

              {/* 數量顯示 */}
              <div className="flex-1">
                <input
                  type="number"
                  value={initialStock}
                  onChange={(e) => setInitialStock(e.target.value)}
                  placeholder="0"
                  min="0"
                  step="0.5"
                  className="field num h-16 text-center text-2xl font-bold"
                />
              </div>

              {/* 增加按鈕 */}
              <button
                onClick={() => {
                  const current = parseFloat(initialStock) || 0;
                  const newValue = current + 0.5;
                  setInitialStock(newValue.toString());
                }}
                aria-label="增加"
                className="flex h-16 w-16 items-center justify-center border border-outline transition-colors hover:bg-on-surface/8 active:bg-surface-container"
              >
                <span className="text-2xl font-bold text-on-surface">+</span>
              </button>
            </div>
            {/* 單位顯示 */}
            {unit && (
              <div className="text-center">
                <span className="text-sm text-on-surface-variant">{unit}</span>
              </div>
            )}
          </div>
        </div>

        {/* 單位 */}
        <div>
          <label className="mb-2 block text-sm text-on-surface-variant">
            單位：<span className="text-on-surface">*</span>
          </label>
          <input
            type="text"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="請選擇或自行輸入"
            className="field"
          />

          {/* 快選標籤 */}
          <div className="mt-3">
            <p className="mb-2 text-xs text-on-surface-variant">快選：</p>
            <div className="flex flex-wrap gap-2">
              {COMMON_UNITS.map((u) => (
                <button
                  key={u}
                  onClick={() => setUnit(u)}
                  className={`min-h-10 min-w-10 border px-3 text-sm transition-colors ${
                    unit === u
                      ? 'border-primary bg-primary font-semibold text-on-primary'
                      : 'border-outline text-on-surface hover:bg-on-surface/8'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 常態性備品 */}
        <div>
          <label className="mb-3 block text-sm text-on-surface-variant">
            物品性質：
          </label>
          <button
            onClick={() => setIsRegularItem(!isRegularItem)}
            className={`w-full border p-4 text-left transition-colors ${
              isRegularItem
                ? 'border-on-surface'
                : 'border-outline hover:bg-on-surface/8'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-on-surface">常態性備品</span>
                <p className="mt-1 text-xs text-on-surface-variant">需要長期穩定供應的物品</p>
              </div>
              <div className={`flex h-6 w-6 items-center justify-center border transition-colors ${
                isRegularItem ? 'border-primary bg-primary' : 'border-outline'
              }`}>
                {isRegularItem && (
                  <span className="text-sm font-bold text-on-primary">✓</span>
                )}
              </div>
            </div>
          </button>
        </div>

        {/* 備註 */}
        <div>
          <label className="mb-2 block text-sm text-on-surface-variant">
            備註（選填）：
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="例如：放置位置、注意事項等..."
            rows={3}
            className="field resize-none text-sm"
          />
        </div>

        {/* 上傳照片 */}
        <div>
          <label className="mb-2 block text-sm text-on-surface-variant">
            上傳照片（選填，最多 5 張）：
          </label>

          {/* 照片預覽 */}
          {images.length > 0 && (
            <div className="grid grid-cols-3 gap-2 mb-3">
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

          {/* 上傳按鈕 */}
          {images.length < 5 && (
            <label className="block w-full cursor-pointer border border-dashed border-outline p-4 transition-colors hover:border-on-surface">
              <div className="text-center">
                <span className="text-sm text-on-surface-variant">
                  點擊上傳照片
                </span>
                <p className="mt-1 text-xs text-on-surface-variant">
                  支援 JPG、PNG，單檔小於 5MB
                </p>
              </div>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handleImageUpload}
                className="hidden"
              />
            </label>
          )}
        </div>

        {/* 送出按鈕 */}
        <button
          onClick={handleSubmit}
          className="btn-primary w-full"
        >
          確認新增
        </button>
      </main>
    </div>
  );
}

export default function NewItemPage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-on-surface-variant">載入中...</div>
      </div>
    }>
      <NewItemForm />
    </Suspense>
  );
}
