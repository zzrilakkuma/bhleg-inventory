"use client";

// 登入進首頁後問一次要不要開通知。系統的允許視窗只能由點擊觸發（iOS 規定），所以先用自己的提示問。
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import toast from 'react-hot-toast';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DURATION, EASE_OUT } from '@/lib/motion';
import { dismissPrompt, enablePush, promptDismissed, readPushState } from '@/lib/push/device';

const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

export default function PushPrompt({ supabase }: { supabase: SupabaseClient }) {
  const [ask, setAsk] = useState<'enable' | 'install' | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!vapid || promptDismissed()) return;
    let alive = true;
    readPushState(supabase).then((s) => {
      if (alive) setAsk(s === 'off' ? 'enable' : s === 'needs-install' ? 'install' : null);
    }).catch(() => {});
    return () => { alive = false; };
  }, [supabase]);

  const dismiss = () => { dismissPrompt(); setAsk(null); };

  const enable = async () => {
    setBusy(true);
    try {
      await enablePush(supabase, vapid!);
      toast.success('通知已開啟');
      setAsk(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '開啟失敗，請稍後再試');
      // 在系統視窗按了不允許，就不再追問
      if (Notification.permission !== 'granted') dismiss();
    } finally { setBusy(false); }
  };

  return (
    <AnimatePresence>
      {ask && (
        <motion.section key="push-prompt" aria-labelledby="push-prompt-title"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          transition={{ duration: DURATION.slow, ease: EASE_OUT }}
          className="sticky bottom-4 z-40 mt-auto w-full max-w-[480px] border border-on-surface bg-surface-container-high p-4">
          <h2 id="push-prompt-title" className="font-brand font-bold text-lg text-on-surface">
            {ask === 'enable' ? '要開啟通知嗎？' : '加到主畫面，就能收通知'}
          </h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            {ask === 'enable'
              ? '有人登記奉納時通知你，內容不含姓名與金額。'
              : '用 Safari 點「分享」→「加入主畫面」，再從主畫面的圖示打開巢穴。'}
          </p>
          <div className="mt-4 flex gap-2">
            {ask === 'enable' && (
              <button type="button" disabled={busy} onClick={enable} className="btn-primary flex-1">{busy ? '開啟中...' : '開啟通知'}</button>
            )}
            <button type="button" disabled={busy} onClick={dismiss} className="btn-secondary flex-1 !min-h-12">
              {ask === 'enable' ? '先不要' : '知道了'}
            </button>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
