// route 共用：service role client、讀 cookie 的登入者。只能在伺服器端用。
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export const adminClient = (): SupabaseClient | null => {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
};

/** 有登入就回傳使用者 id，否則 null（只讀 cookie，不寫入）。 */
export const signedInUserId = async (): Promise<string | null> => {
  const cookieStore = await cookies();
  const client = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} },
  });
  const { data } = await client.auth.getClaims(); // 本地驗 JWT，省一次 Auth 往返
  return (data?.claims?.sub as string | undefined) ?? null;
};
