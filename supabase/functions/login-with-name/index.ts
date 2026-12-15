import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const bodyText = await req.text();
    if (!bodyText) {
      return new Response(JSON.stringify({ error: 'Request body is empty.' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 400,
      });
    }

    const { action, email, name, safeWord } = JSON.parse(bodyText);

    // Create a Supabase admin client
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // --- ACTION: WARM ---
    // 登入頁一載入就呼叫：冷啟動的 worker 第一次連資料庫與驗證服務要多花約 1 秒，
    // 趁使用者還在打字時先付掉，送出登入時就是熱的。
    if (action === 'warm') {
      await Promise.all([
        supabaseAdmin.from('profiles').select('id').limit(1),
        supabaseAdmin.auth.admin.getUserById('00000000-0000-0000-0000-000000000000'),
        // 密碼驗證那條路也要暖：用不存在的帳號登入一次，預期失敗。
        fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/token?grant_type=password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: Deno.env.get('SUPABASE_ANON_KEY') ?? '' },
          body: JSON.stringify({ email: 'warm@invalid.example', password: 'warm-up-only' }),
        }).then((r) => r.body?.cancel()),
      ]);
      return new Response(null, { headers: corsHeaders, status: 204 });
    }

    // --- ACTION: CHECK EMAIL ---
    if (action === 'check-email') {
      if (!email) {
        return new Response(JSON.stringify({ error: 'Email is required' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 400,
        });
      }
      
      const { data: { users }, error: listError } = await supabaseAdmin.auth.admin.listUsers();
      if (listError) throw listError;
      
      const exists = users.some(u => u.email?.toLowerCase() === email.toLowerCase());
      
      return new Response(JSON.stringify({ exists }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      });
    }

    // --- ACTION: LOGIN (Default) ---
    if (!name || !safeWord) {
      return new Response(JSON.stringify({ error: 'Name and safe word are required.' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 400,
      });
    }

    // 各階段耗時，放在 Server-Timing 標頭回傳，方便從外面看冷啟動慢在哪一段。
    const marks: string[] = [];
    let last = performance.now();
    const mark = (stage: string) => {
      const now = performance.now();
      marks.push(`${stage};dur=${Math.round(now - last)}`);
      last = now;
    };

    // 1. Find user ID from profiles
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .ilike('name', name)
      .single();
    mark('profile');

    if (profileError || !profile) {
      return new Response(JSON.stringify({ error: 'Invalid credentials' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 401,
      });
    }

    // 2. Get user details
    const { data: { user }, error: userError } = await supabaseAdmin.auth.admin.getUserById(profile.id);
    mark('user');
    if (userError || !user || !user.email) {
      return new Response(JSON.stringify({ error: 'Could not find user details' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500,
      });
    }

    // 3. Sign in
    const supabase = createClient(
        Deno.env.get('SUPABASE_URL') ?? '',
        Deno.env.get('SUPABASE_ANON_KEY') ?? ''
    );
    mark('client');

    const { data: sessionData, error: signInError } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: safeWord,
    });
    mark('signin');

    if (signInError) {
       return new Response(JSON.stringify({ error: 'Invalid credentials' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 401,
      });
    }

    return new Response(JSON.stringify(sessionData), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Server-Timing': marks.join(', ') },
      status: 200,
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    });
  }
});