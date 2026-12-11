"use client";

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { supabase } from '@/lib/supabase-client';
import { bannerText, getEmergencies, openEmergency, type Emergency } from '@/lib/fund-v2/emergency';

export const EMERGENCY_CHANGED = 'fund-emergency-changed';

export default function EmergencyBanner() {
  const [open, setOpen] = useState<Emergency | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    let alive = true;
    const load = () => {
      getEmergencies(supabase)
        .then((list) => { if (alive) setOpen(openEmergency(list)); })
        .catch(() => { /* 暫時讀取失敗：保留上次的狀態，不讓進行中的緊急狀態橫幅消失 */ });
    };
    load();
    window.addEventListener(EMERGENCY_CHANGED, load);
    return () => { alive = false; window.removeEventListener(EMERGENCY_CHANGED, load); };
  }, [pathname]);

  if (!open) return null;
  return (
    <div role="status" className="mx-auto mt-4 w-[calc(100%-2.5rem)] max-w-[480px] md:max-w-3xl error-banner">
      ！{bannerText(open)}
    </div>
  );
}
