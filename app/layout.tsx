import type { Metadata, Viewport } from "next";
import { Noto_Sans_TC, Noto_Serif_TC } from "next/font/google";
import { Toaster } from "react-hot-toast";
import "./globals.css";
import MotionProvider from "./motion-provider";

const notoSansTC = Noto_Sans_TC({
  variable: "--font-noto-sans-tc",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

// 明體：告示牌標題、清單標題、英文小副標（--font-brand）
const notoSerifTC = Noto_Serif_TC({
  variable: "--font-noto-serif-tc",
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "巢穴",
  description: "巢穴的物資與公基金",
  appleWebApp: { capable: true, title: "巢穴", statusBarStyle: "black" },
};

export const viewport: Viewport = {
  themeColor: "#0f0e0c",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // 字型變數放在 <html>，:root 的 token 才讀得到
    <html lang="zh-TW" className={`${notoSansTC.variable} ${notoSerifTC.variable}`}>
      <body className="antialiased">
        <Toaster
          position="top-center"
          toastOptions={{
            duration: 3000,
            style: {
              background: 'var(--md-sys-color-surface-container-high)',
              color: 'var(--md-sys-color-on-surface)',
              border: '1px solid var(--md-sys-color-outline)',
              borderRadius: 0,
              boxShadow: 'none',
              fontFamily: 'var(--md-sys-typescale-plain-font)',
            },
            success: {
              iconTheme: {
                primary: 'var(--md-sys-color-on-surface)',
                secondary: 'var(--md-sys-color-surface-container-high)',
              },
            },
            error: {
              iconTheme: {
                primary: 'var(--md-sys-color-error)',
                secondary: 'var(--md-sys-color-surface-container-high)',
              },
            },
          }}
        />
        <MotionProvider>{children}</MotionProvider>
      </body>
    </html>
  );
}
