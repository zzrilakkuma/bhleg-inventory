import Anthropic from '@anthropic-ai/sdk';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { handle, PER_MINUTE } from '@/lib/inventory-ai/handler';
import { createRateLimiter } from '@/lib/fund-ai/limits';

export const runtime = 'nodejs';
export const maxDuration = 120;

// 記憶體計數：每個 server instance 各自計算；每日上限在資料庫。
const limiter = createRateLimiter(PER_MINUTE);

export async function POST(req: Request) {
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (list) => {
          try { list.forEach(({ name, value, options }) => cookieStore.set(name, value, options)); } catch { /* 唯讀情境忽略 */ }
        },
      },
    },
  );
  return handle(req, { supabase, anthropic: new Anthropic({ timeout: 100_000, maxRetries: 1 }), limiter });
}
