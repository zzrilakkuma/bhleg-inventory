// 支出憑證照片：私有 bucket fund-vouchers，路徑 YYYY-MM/<uuid>.jpg 存在 fund_expenses.photo_path。
import type { SupabaseClient } from '@supabase/supabase-js';

export const VOUCHER_BUCKET = 'fund-vouchers';
export const VOUCHER_MAX_BYTES = 900_000;

export const voucherPhotoPath = (date: string, id: string) => `${date.slice(0, 7)}/${id}.jpg`;

export const uploadVoucherPhoto = async (client: SupabaseClient, blob: Blob, date: string): Promise<string> => {
  const path = voucherPhotoPath(date, crypto.randomUUID());
  const { error } = await client.storage.from(VOUCHER_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(`憑證照片上傳失敗：${error.message}`);
  return path;
};

/** 失敗只記 console：照片多留一張不影響帳。 */
export const removeVoucherPhoto = async (client: SupabaseClient, path: string) => {
  const { error } = await client.storage.from(VOUCHER_BUCKET).remove([path]);
  if (error) console.warn('憑證照片刪除失敗', error.message);
};

export const voucherPhotoUrl = async (client: SupabaseClient, path: string): Promise<string> => {
  const { data, error } = await client.storage.from(VOUCHER_BUCKET).createSignedUrl(path, 3600);
  if (error || !data) throw new Error(error?.message ?? '讀不到憑證照片');
  return data.signedUrl;
};
