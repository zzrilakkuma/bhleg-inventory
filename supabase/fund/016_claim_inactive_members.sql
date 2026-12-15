-- 016: 不在籍的成員也能在「你是哪一位？」選自己並登入（拿掉 active 條件）。
create or replace function public.unclaimed_fund_members()
returns table (id integer, nickname text)
language sql stable security definer set search_path = public as $$
  select m.id, m.nickname from fund_members m
  where m.user_id is null and auth.uid() is not null
  order by m.active desc, m.sort_order, m.id;
$$;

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
   where id = p_member_id and user_id is null
   returning nickname into nick;
  if nick is null then raise exception '這位已經被選走了'; end if;
  if char_length(nick) >= 3 and not exists (select 1 from profiles where name = nick and id <> uid) then
    update profiles set name = nick where id = uid;
  end if;
end; $$;
