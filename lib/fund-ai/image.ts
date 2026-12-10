// 照片壓縮（瀏覽器端）：長邊 ≤ 1568、轉 JPEG。AI 助理用 ≤ 400KB、不存檔；憑證照片另存。
import { LIMITS, ERR_IMAGE_TOO_BIG } from './limits.ts';

export function fitSize(w: number, h: number, maxEdge = 1568): { w: number; h: number } {
  const edge = Math.max(w, h);
  if (edge <= maxEdge) return { w, h };
  const r = maxEdge / edge;
  return { w: Math.round(w * r), h: Math.round(h * r) };
}

const QUALITIES = [0.85, 0.7, 0.55, 0.4];

const toBase64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(String(fr.result).replace(/^data:[^,]*,/, ''));
  fr.onerror = () => reject(fr.error ?? new Error('讀取圖片失敗'));
  fr.readAsDataURL(blob);
});

/** 只能在瀏覽器呼叫。長邊縮到 maxEdge、轉 JPEG，品質由高往低試，仍超過 maxBytes 就丟出「圖片太大」。 */
export async function compressImageBlob(file: File, maxBytes: number = LIMITS.maxImageBytes, maxEdge = 1568): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const { w, h } = fitSize(bmp.width, bmp.height, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('無法處理圖片');
    ctx.fillStyle = '#fff'; // 透明 PNG 轉 JPEG 時避免變黑底
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    for (const q of QUALITIES) {
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', q));
      if (!blob) throw new Error('無法處理圖片');
      if (blob.size <= maxBytes) return blob;
    }
    throw new Error(ERR_IMAGE_TOO_BIG);
  } finally {
    bmp.close();
  }
}

/** 只能在瀏覽器呼叫。給 AI 助理用：≤ LIMITS.maxImageBytes 的 base64 JPEG。 */
export async function compressImage(file: File): Promise<{ mediaType: 'image/jpeg'; data: string; bytes: number }> {
  const blob = await compressImageBlob(file);
  return { mediaType: 'image/jpeg', data: await toBase64(blob), bytes: blob.size };
}
