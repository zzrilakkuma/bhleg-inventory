import type { MetadataRoute } from 'next';

// 加入主畫面用：從主畫面打開時沒有瀏覽器網址列
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: '巢穴',
    short_name: '巢穴',
    description: '巢穴的物資與公基金',
    lang: 'zh-TW',
    start_url: '/',
    display: 'standalone',
    background_color: '#0f0e0c',
    theme_color: '#0f0e0c',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
