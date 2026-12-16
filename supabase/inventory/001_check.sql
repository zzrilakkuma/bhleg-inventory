-- 001 的檢查：只在測試庫（ref yibo）跑。全部包在交易裡，最後 rollback，不留資料。
-- 用法：node --env-file=.env.development.local scripts/psql.cjs -f supabase/inventory/001_check.sql
begin;

-- 準備（以 postgres 身分）：兩個測試物品、一個已綁定且在籍的成員帳號
insert into items (name, category, unit, stock) values ('__t_醬油', '廚房', '瓶', 1), ('__t_蛋', '廚房', '顆', 5);
select set_config('t.member', (select user_id::text from fund_members where user_id is not null and active order by id limit 1), true);
select set_config('t.soy', (select id::text from items where name = '__t_醬油'), true);
select set_config('t.egg', (select id::text from items where name = '__t_蛋'), true);
do $$ begin
  if current_setting('t.member', true) is null or current_setting('t.member') = '' then
    raise exception 'CHECK SETUP: no claimed active member in this database';
  end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.member'), 'role', 'authenticated')::text, true);
set local role authenticated;

-- 1. 入庫 2：庫存 +2，stock_after 正確，created_by 是自己，備註空白 → 「入庫」
do $$
declare r jsonb; egg bigint := current_setting('t.egg')::bigint; rec records%rowtype;
begin
  r := inventory_apply_moves(jsonb_build_array(jsonb_build_object('type', 'in', 'itemId', egg, 'newItem', null, 'quantity', 2, 'note', null)));
  if (select stock from items where id = egg) <> 7 then raise exception 'CHECK 1: stock not 7'; end if;
  select * into rec from records where id = (r->0->>'recordId')::bigint;
  if rec.stock_after <> 7 or (r->0->>'stockAfter')::numeric <> 7 then raise exception 'CHECK 1: stock_after'; end if;
  if rec.created_by::text <> current_setting('t.member') then raise exception 'CHECK 1: created_by'; end if;
  if rec.reason <> '入庫' then raise exception 'CHECK 1: default reason %', rec.reason; end if;
end $$;

-- 2. 庫存 1 的物品，同一次出庫兩筆各 1：整批失敗、庫存仍 1、沒有新 records
do $$
declare soy bigint := current_setting('t.soy')::bigint; n0 int; failed boolean := false;
begin
  select count(*) into n0 from records where item_id = soy;
  begin
    perform inventory_apply_moves(jsonb_build_array(
      jsonb_build_object('type', 'out', 'itemId', soy, 'newItem', null, 'quantity', 1, 'note', '拿去煮'),
      jsonb_build_object('type', 'out', 'itemId', soy, 'newItem', null, 'quantity', 1, 'note', null)));
  exception when others then failed := true;
  end;
  if not failed then raise exception 'CHECK 2: double out should fail'; end if;
  if (select stock from items where id = soy) <> 1 then raise exception 'CHECK 2: stock changed'; end if;
  if (select count(*) from records where item_id = soy) <> n0 then raise exception 'CHECK 2: records written'; end if;
end $$;

-- 3. 新物品入庫；同名（大小寫／空白不同）再建失敗
do $$
declare r jsonb; failed boolean := false;
begin
  r := inventory_apply_moves(jsonb_build_array(jsonb_build_object('type', 'in', 'itemId', null,
    'newItem', jsonb_build_object('name', ' __T_Coffee ', 'category', '廚房', 'unit', '盒'), 'quantity', 3, 'note', null)));
  if (select stock from items where id = (r->0->>'itemId')::bigint) <> 3 then raise exception 'CHECK 3: new item stock'; end if;
  if (select name from items where id = (r->0->>'itemId')::bigint) <> '__T_Coffee' then raise exception 'CHECK 3: name not trimmed'; end if;
  begin
    perform inventory_apply_moves(jsonb_build_array(jsonb_build_object('type', 'in', 'itemId', null,
      'newItem', jsonb_build_object('name', '__t_coffee', 'category', '廚房', 'unit', '盒'), 'quantity', 1, 'note', null)));
  exception when others then failed := true;
  end;
  if not failed then raise exception 'CHECK 3: duplicate name should fail'; end if;
end $$;

-- 4. 不合法的輸入都失敗
do $$
declare egg bigint := current_setting('t.egg')::bigint; bad jsonb; ok boolean;
begin
  foreach bad in array array[
    jsonb_build_object('type', 'out', 'itemId', null, 'newItem', jsonb_build_object('name', '__t_x', 'category', '廚房', 'unit', '個'), 'quantity', 1, 'note', null),
    jsonb_build_object('type', 'in', 'itemId', null, 'newItem', jsonb_build_object('name', '__t_y', 'category', '外太空', 'unit', '個'), 'quantity', 1, 'note', null),
    jsonb_build_object('type', 'in', 'itemId', egg, 'newItem', null, 'quantity', 0, 'note', null),
    jsonb_build_object('type', 'in', 'itemId', egg, 'newItem', null, 'quantity', -1, 'note', null),
    jsonb_build_object('type', 'sideways', 'itemId', egg, 'newItem', null, 'quantity', 1, 'note', null),
    jsonb_build_object('type', 'in', 'itemId', null, 'newItem', null, 'quantity', 1, 'note', null),
    jsonb_build_object('type', 'in', 'itemId', egg, 'newItem', null, 'quantity', '2', 'note', null),
    jsonb_build_object('type', 'in', 'itemId', egg, 'newItem', null, 'quantity', 'NaN', 'note', null),
    jsonb_build_object('type', 'in', 'itemId', egg, 'newItem', null, 'quantity', 'Infinity', 'note', null)
  ] loop
    ok := false;
    begin
      perform inventory_apply_moves(jsonb_build_array(bad));
    exception when others then ok := true;
    end;
    if not ok then raise exception 'CHECK 4: accepted %', bad; end if;
  end loop;
end $$;

-- 5. 每日次數：上限 2 → ok, ok, daily_limit
do $$
declare a text; b text; c text;
begin
  a := inventory_ai_take_quota(current_date, 2);
  b := inventory_ai_take_quota(current_date, 2);
  c := inventory_ai_take_quota(current_date, 2);
  if a <> 'ok' or b <> 'ok' or c <> 'daily_limit' then raise exception 'CHECK 5: % % %', a, b, c; end if;
end $$;

-- 6. 沒有綁定成員的帳號 → not_member
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
do $$ begin
  if inventory_ai_take_quota(current_date, 30) <> 'not_member' then raise exception 'CHECK 6: not_member'; end if;
end $$;

select 'INVENTORY CHECK OK';
rollback;
