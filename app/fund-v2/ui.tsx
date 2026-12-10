"use client";

import { useEffect } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { fmtAmount } from '@/lib/fund';
import { DURATION, EASE_IN, EASE_OUT } from '@/lib/motion';

export function Amount({ value, kind, size = 'base' }: {
  value: number; kind?: 'in' | 'out' | 'neutral'; size?: 'sm' | 'base' | 'lg' | 'xl';
}) {
  // 收支不靠顏色：收入骨白加粗加「+」，支出次要字加「−」。金額不做跳號動畫。
  const negative = value < 0;
  const income = !negative && kind === 'in' && value > 0;
  const tone = negative || kind === 'out' ? 'text-on-surface-variant font-normal'
    : income ? 'text-on-surface font-bold'
    : kind === 'neutral' ? 'text-on-surface-variant' : 'text-on-surface';
  const sz = { sm: 'text-sm', base: 'text-base', lg: 'text-xl font-semibold', xl: 'font-brand text-[40px] leading-[48px] font-bold' }[size];
  const text = negative ? `\u2212${Math.abs(value).toLocaleString()}` : `${income ? '+' : ''}${fmtAmount(value)}`;
  return <span className={`num ${sz} ${tone}`}>{text}</span>;
}

export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`border border-outline bg-surface p-4 ${className}`}>{children}</div>;
}

export function Chip({ on, onClick, children }: { on?: boolean; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on === undefined ? undefined : on}
      className={`min-h-10 px-3 border text-sm transition-colors duration-150 ${
        on ? 'border-primary bg-primary text-on-primary font-semibold' : 'border-outline text-on-surface hover:bg-on-surface/8 active:bg-surface-container'}`}>
      {children}
    </button>
  );
}

/** 手機底部抽屜；桌面置中顯示。Escape 或「關閉」關閉。 */
export function Sheet({ open, onClose, title, 'aria-label': ariaLabel, children }: {
  open: boolean; onClose: () => void; title?: string; 'aria-label'?: string; children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <SheetLayer>
          <motion.div className="absolute inset-0 bg-scrim" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: DURATION.fast, ease: EASE_IN } }}
            transition={{ duration: DURATION.slow, ease: EASE_OUT }} />
          <motion.div role="dialog" aria-modal="true" aria-label={ariaLabel ?? title}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: DURATION.fast, ease: EASE_IN } }}
            transition={{ duration: DURATION.slow, ease: EASE_OUT }}
            className="relative w-full md:max-w-lg max-h-[85vh] overflow-y-auto border border-on-surface bg-surface-container p-4 pb-8">
            <div className="flex items-start justify-between gap-3 mb-3">
              {title ? <h2 className="font-brand text-lg font-bold tracking-[0.12em] text-on-surface">{title}</h2> : <span />}
              <button type="button" onClick={onClose} autoFocus
                className="shrink-0 min-h-10 px-3 border border-outline text-sm text-on-surface hover:bg-on-surface/8 active:bg-surface-container-high">關閉</button>
            </div>
            {children}
          </motion.div>
        </SheetLayer>
      )}
    </AnimatePresence>
  );
}

/** 抽屜外層；退場動畫期間不攔截點擊，讓底下頁面立即可操作。 */
function SheetLayer({ children }: { children: React.ReactNode }) {
  const present = useIsPresent();
  return (
    <div className={`fixed inset-0 z-50 flex items-end md:items-center md:justify-center ${present ? '' : 'pointer-events-none'}`}>
      {children}
    </div>
  );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-xs text-on-surface-variant mb-2 mt-4">{children}</div>;
}
