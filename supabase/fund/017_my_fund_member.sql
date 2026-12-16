-- 017: 我綁定的成員 id（在籍或不在籍都算），沒綁回 null。登入後判斷要不要去選人頁用。
create or replace function public.my_fund_member()
returns integer language sql stable security definer set search_path = public as $$
  select id from fund_members where user_id = auth.uid() limit 1;
$$;
revoke all on function public.my_fund_member() from public, anon;
grant execute on function public.my_fund_member() to authenticated;
