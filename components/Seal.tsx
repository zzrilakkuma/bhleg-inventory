/* eslint-disable @next/next/no-img-element */

// 角落星印：只放在告示牌右上角（首頁繳奉納牌、公基金頁首）。
// public/seal.svg 目前是示意圖；PM 會用正式 logo 以同一檔名（seal.svg）覆蓋，這裡不必改。
export default function Seal({ className = 'plate-seal' }: { className?: string }) {
  return <img src="/seal.svg" alt="" aria-hidden="true" className={className} />;
}
