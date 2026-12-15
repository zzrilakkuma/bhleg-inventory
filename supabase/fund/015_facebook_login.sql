-- 015: Facebook 登入。登入後自己從成員名單選「我是誰」，綁定 fund_members.user_id。

-- 1. 新使用者的 profile 名稱：Facebook 帳號的 metadata 有 name／full_name；
--    名稱撞到既有的就加上 id 前 4 碼，不讓註冊失敗。選定成員後會改成成員暱稱。
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  base text := coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''),
                        nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
                        'user');
  final text := base;
begin
  -- profiles.name 至少 3 個字（name_length）；太短或撞名都加 id 前 4 碼
  if char_length(final) < 3 or exists (select 1 from profiles where name = final) then
    final := base || '-' || left(new.id::text, 4);
  end if;
  insert into profiles (id, name) values (new.id, final);
  return new;
end; $$;

-- 2. 一個帳號只能綁一位成員。
create unique index if not exists fund_members_user_id_key on fund_members (user_id) where user_id is not null;

-- 3. 還沒有人綁定的在籍成員（給「你是哪一位？」頁面）。
create or replace function public.unclaimed_fund_members()
returns table (id integer, nickname text)
language sql stable security definer set search_path = public as $$
  select m.id, m.nickname from fund_members m
  where m.active and m.user_id is null and auth.uid() is not null
  order by m.sort_order, m.id;
$$;

-- 4. 綁定自己：自己還沒綁、對方也還沒被綁才行。profile 名稱改成成員暱稱（夠 3 個字且沒被佔用時）。
create or replace function public.claim_fund_member(p_member_id integer)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  nick text;
begin
  if uid is null then raise exception '請先登入'; end if;
  if exists (select 1 from fund_members where user_id = uid) then
    raise exception '你已經選過了';
  end if;
  update fund_members set user_id = uid
   where id = p_member_id and active and user_id is null
   returning nickname into nick;
  if nick is null then raise exception '這位已經被選走了'; end if;
  if char_length(nick) >= 3 and not exists (select 1 from profiles where name = nick and id <> uid) then
    update profiles set name = nick where id = uid;
  end if;
end; $$;

revoke all on function public.unclaimed_fund_members() from public, anon;
revoke all on function public.claim_fund_member(integer) from public, anon;
grant execute on function public.unclaimed_fund_members() to authenticated;
grant execute on function public.claim_fund_member(integer) to authenticated;
