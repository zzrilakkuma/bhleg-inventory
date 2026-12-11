/* eslint-disable @next/next/no-img-element */

// 角落星印：只放在告示牌右上角（首頁繳奉納牌、公基金頁首）。
// public/seal.png：柏萊赫之花（白），原圖在 product-design/brand/。
export default function Seal({ className = 'plate-seal' }: { className?: string }) {
  return <img src="/seal.png" alt="" aria-hidden="true" className={className} />;
}
