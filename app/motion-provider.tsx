"use client";

import { MotionConfig } from 'framer-motion';

/** 讓全站 framer-motion 動畫遵守系統「減少動態效果」設定。 */
export default function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
