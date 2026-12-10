import Anthropic from '@anthropic-ai/sdk';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { handle } from '@/lib/fund-ai/handler';
import { LIMITS, createRateLimiter } from '@/lib/fund-ai/limits';

export const runtime = 'nodejs';
export const maxDuration = 120;

// 記憶體計數：每個 server instance 各自計算（已接受的取捨）。
const limiter = createRateLimiter(LIMITS.perMinute);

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
  // new Anthropic() 缺 ANTHROPIC_API_KEY 時才在呼叫模型時失敗，由 handle 轉成 502。
  // timeout／maxRetries 讓模型逾時在 maxDuration 之前以 JSON 502 回應，而不是被平台以非 JSON 504 砍掉。
  return handle(req, { supabase, anthropic: new Anthropic({ timeout: 100_000, maxRetries: 1 }), limiter });
}
