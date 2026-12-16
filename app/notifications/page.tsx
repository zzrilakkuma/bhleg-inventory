"use client";

// 這台裝置的推播開關，所有成員都能開。
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase-client';
import { disablePush, dismissPrompt, enablePush, readPushState, type PushState } from '@/lib/push/device';
import { Card } from '../fund-v2/ui';

const btnCls = 'btn-secondary text-sm shrink-0';

const HINT: Record<PushState, string> = {
  unsupported: '這個瀏覽器不支援通知。請改用 Chrome、Edge、Firefox，或 iPhone 的 Safari（加入主畫面後）。',
  'needs-install': 'iPhone／iPad 要先把巢穴加到主畫面才能收通知：用 Safari 打開本站，點「分享」→「加入主畫面」，再從主畫面打開巢穴，回到這裡開啟。',
  blocked: '這台裝置的通知被封鎖了。請到系統或瀏覽器的設定，允許巢穴發送通知，再回來開啟。',
  off: '只有這台裝置會有通知，換手機或電腦要各自開啟。',
  on: '這台裝置會收到通知（內容不含姓名與金額）。關閉後就不會再收到。',
};

export default function NotificationsPage() {
  const [state, setState] = useState<PushState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

  const refresh = useCallback(async () => { setState(await readPushState(supabase)); }, []);
  useEffect(() => { refresh().catch(() => setState('unsupported')); }, [refresh]);

  const toggle = async () => {
    if (busy || !state) return;
    setBusy(true); setErr(null);
    try {
      if (state === 'on') { await disablePush(supabase); dismissPrompt(); toast.success('已關閉這台裝置的通知'); }
      else {
        if (!vapid) throw new Error('尚未設定推播金鑰');
        await enablePush(supabase, vapid);
        toast.success('已開啟，稍後會收到一則測試通知');
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : '操作失敗，請稍後再試');
    } finally {
      setBusy(false);
      await refresh().catch(() => {});
    }
  };

  const canToggle = state === 'on' || state === 'off';
  return (
    <div className="mx-auto min-h-screen w-full max-w-[480px] px-5 py-8 md:px-6">
      <header className="mb-6">
        <Link href="/" className="inline-block py-2 mb-4 text-sm text-on-surface-variant hover:text-on-surface">← 返回首頁</Link>
        <p className="caps">Notifications</p>
        <h1 className="page-title">通知</h1>
      </header>
      {err && <p role="alert" className="error-banner mb-3">！{err}</p>}
      {!state && <p className="text-on-surface-variant text-sm">載入中...</p>}
      {state && (
        <Card>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm">有人登記奉納　<span className={state === 'on' ? 'text-on-surface font-semibold' : 'text-on-surface-variant'}>{state === 'on' ? '已開啟' : '未開啟'}</span></div>
              <div id="push-hint" className="text-xs text-on-surface-variant mt-1">{HINT[state]}</div>
            </div>
            {canToggle && (
              <button type="button" disabled={busy} onClick={toggle} aria-describedby="push-hint" className={btnCls}>
                {state === 'on' ? '關閉' : '開啟'}
              </button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
