import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

// Google（OAuth）登入回來：用 code 換 session，再去「你是哪一位？」頁（已綁定的會再被導回首頁）。
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  if (!code) return NextResponse.redirect(new URL('/login?error=oauth', url.origin));

  const cookieStore = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => list.forEach(({ name, value, options }) => cookieStore.set(name, value, options)),
    },
  });
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL('/login?error=oauth', url.origin));
  // 已綁成員直接回首頁；還沒綁的才去選人頁
  const { data: mine } = await supabase.rpc('my_fund_member');
  return NextResponse.redirect(new URL(mine ? '/' : '/welcome', url.origin));
}
