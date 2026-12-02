"use client";

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, animate, motion, useAnimationControls, useIsPresent, useReducedMotion } from 'framer-motion';
import { fmtAmount } from '@/lib/fund';
import { DURATION, EASE_OUT, SPRING_PRESS, TAP_SCALE } from '@/lib/motion';

export function Amount({ value, kind, size = 'base' }: {
  value: number; kind?: 'in' | 'out' | 'neutral'; size?: 'sm' | 'base' | 'lg' | 'xl';
}) {
  const color = value < 0 ? 'text-[#FF0055]' : kind === 'in' ? 'text-[#00FF41]' : kind === 'neutral' ? 'text-gray-400' : 'text-white';
  const sz = { sm: 'text-sm', base: 'text-base', lg: 'text-xl font-semibold', xl: 'text-3xl font-bold' }[size];
  const display = useRollingNumber(value);
  return <span className={`font-mono tabular-nums ${sz} ${color}`}>{fmtAmount(display)}</span>;
}

/** 值變動時從目前顯示的數字滾到新值；首次掛載與「減少動態效果」時直接顯示。 */
function useRollingNumber(value: number): number {
  const [display, setDisplay] = useState(value);
  const shown = useRef(value);
  const reduce = useReducedMotion();
  // 減少動態效果時直接同步（render 期間調整 state，避免停留在舊數字）
  if (reduce && display !== value) setDisplay(value);
  useEffect(() => {
    if (shown.current === value) return;
    if (reduce) { shown.current = value; return; }
    const controls = animate(shown.current, value, {
      duration: DURATION.number, ease: EASE_OUT,
      onUpdate: (v) => { shown.current = v; setDisplay(Math.round(v)); },
      onComplete: () => { shown.current = value; setDisplay(value); },
    });
    return () => controls.stop();
  }, [value, reduce]);
  return display;
}

export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded border border-[#333333] bg-[#0a0a0a] p-4 ${className}`}>{children}</div>;
}

export function Chip({ on, onClick, children }: { on?: boolean; onClick?: () => void; children: React.ReactNode }) {
  const pulse = useAnimationControls();
  const wasOn = useRef(on);
  useEffect(() => {
    if (on && !wasOn.current) pulse.start({ scale: [null, 1.06, 1], transition: { duration: DURATION.base, ease: EASE_OUT } });
    wasOn.current = on;
  }, [on, pulse]);
  return (
    <motion.button type="button" onClick={onClick} aria-pressed={on === undefined ? undefined : on}
      animate={pulse} whileTap={{ scale: TAP_SCALE, transition: SPRING_PRESS }}
      className={`px-3 py-2 rounded border text-sm transition-colors ${
        on ? 'border-[#00FF41] text-[#00FF41] bg-[rgba(0,255,65,0.1)]' : 'border-[#333333] text-gray-400 hover:border-[#555555]'}`}>
      {children}
    </motion.button>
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
  const desktop = useIsDesktop();
  const hidden = desktop ? { opacity: 0, scale: 0.96 } : { y: '100%' };
  return (
    <AnimatePresence>
      {open && (
        <SheetLayer>
          <motion.div className="absolute inset-0 bg-black/70" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: DURATION.base }} />
          <motion.div role="dialog" aria-modal="true" aria-label={ariaLabel ?? title}
            initial={hidden} animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ ...hidden, transition: { duration: DURATION.base, ease: EASE_OUT } }}
            transition={{ duration: DURATION.slow, ease: EASE_OUT }}
            className="relative w-full md:max-w-lg max-h-[85vh] overflow-y-auto rounded-t-xl md:rounded-xl border border-[#333333] bg-[#0a0a0a] p-4 pb-8">
            <div className="flex items-start justify-between gap-3 mb-3">
              {title ? <h2 className="text-base font-semibold text-white">{title}</h2> : <span />}
              <button type="button" onClick={onClose} autoFocus
                className="shrink-0 px-3 py-1 rounded border border-[#333333] text-sm text-gray-400 hover:text-white">關閉</button>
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

/** md 斷點（768px）以上為桌面；首次 render 預設 false。 */
function useIsDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const update = () => setDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return desktop;
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-xs text-gray-500 mb-2 mt-4">{children}</div>;
}
