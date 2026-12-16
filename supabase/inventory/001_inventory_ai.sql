-- 庫存 AI 對話：一次寫完的入庫／出庫、每日 AI 次數與成員綁定檢查。可重複執行。
-- 套用前先確認沒有同名物品（大小寫／前後空白不同也算）：
--   select lower(btrim(name)), count(*) from items group by 1 having count(*) > 1;  -- 應為 0 列

-- 物品名稱不可重複（比對時去掉前後空白、不分大小寫）
create unique index if not exists items_name_norm_idx on items (lower(btrim(name)));

-- 依序套用多筆入庫／出庫；任何一筆失敗就整批回滾（函式在呼叫者的交易內執行）。
-- p_moves：[{type:'in'|'out', itemId:int|null, newItem:{name,category,unit}|null, quantity:number, note:text|null}]
-- 回傳：[{recordId, itemId, stockAfter}]。security invoker：沿用 items／records 的 RLS。
create or replace function inventory_apply_moves(p_moves jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  m jsonb;
  v_type text; v_qty numeric; v_item bigint; v_stock numeric; v_after numeric; v_name text; v_note text; v_rec bigint;
  out jsonb := '[]'::jsonb;
  categories constant text[] := array['廚房', '沙龍（日用品）', '神室（信仰）', '藝廊（展覽）', '中央蘭室（成員）', '倉庫（maker、硬體）'];
begin
  if jsonb_typeof(p_moves) <> 'array' or jsonb_array_length(p_moves) = 0 then raise exception '沒有要寫入的項目'; end if;
  for m in select value from jsonb_array_elements(p_moves) loop
    v_type := m->>'type';
    if v_type is null or v_type not in ('in', 'out') then raise exception '類型只能是入庫或出庫'; end if;
    -- 只收 JSON 數字：字串 "2"、"NaN"、"Infinity" 都會被 numeric 接受，NaN 會讓庫存永遠壞掉
    if jsonb_typeof(m->'quantity') is distinct from 'number' then raise exception '數量必須是數字'; end if;
    v_qty := (m->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception '數量必須大於 0'; end if;

    if jsonb_typeof(m->'newItem') = 'object' then
      if jsonb_typeof(m->'itemId') = 'number' then raise exception '不能同時指定物品與新物品'; end if;
      if v_type <> 'in' then raise exception '新物品只能入庫'; end if;
      v_name := btrim(m->'newItem'->>'name');
      if coalesce(v_name, '') = '' or coalesce(btrim(m->'newItem'->>'unit'), '') = '' then raise exception '新物品需要名稱與單位'; end if;
      if not (m->'newItem'->>'category' = any(categories)) then raise exception '分類不存在：%', m->'newItem'->>'category'; end if;
      if exists (select 1 from items where lower(btrim(name)) = lower(v_name)) then raise exception '已有同名物品：%', v_name; end if;
      insert into items (name, category, unit, stock, created_by)
      values (v_name, m->'newItem'->>'category', btrim(m->'newItem'->>'unit'), 0, auth.uid())
      returning id, stock into v_item, v_stock;
    elsif jsonb_typeof(m->'itemId') = 'number' then
      v_item := (m->>'itemId')::bigint;
      select stock into v_stock from items where id = v_item for update;
      if not found then raise exception '找不到物品 %', v_item; end if;
    else
      raise exception '需要指定物品或新物品';
    end if;

    v_after := case when v_type = 'in' then v_stock + v_qty else v_stock - v_qty end;
    if v_after < 0 then raise exception '庫存不足（現在 %）', v_stock; end if;
    v_note := nullif(btrim(coalesce(m->>'note', '')), '');
    insert into records (item_id, type, quantity, reason, stock_after, created_by)
    values (v_item, v_type, v_qty, coalesce(v_note, case when v_type = 'in' then '入庫' else '出庫' end), v_after, auth.uid())
    returning id into v_rec;
    update items set stock = v_after where id = v_item;
    out := out || jsonb_build_object('recordId', v_rec, 'itemId', v_item, 'stockAfter', v_after);
  end loop;
  return out;
end $$;
grant execute on function inventory_apply_moves(jsonb) to authenticated;

-- 每人每天的 AI 次數（台北日期由呼叫端給）
create table if not exists inventory_ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  count int not null default 0,
  primary key (user_id, day)
);
alter table inventory_ai_usage enable row level security;
drop policy if exists "own usage readable" on inventory_ai_usage;
create policy "own usage readable" on inventory_ai_usage for select to authenticated using (user_id = auth.uid());

-- 綁定檢查＋扣一次：'ok' | 'not_member' | 'daily_limit'。只回傳結果，不外露成員或帳本資料。
create or replace function inventory_ai_take_quota(p_day date, p_limit int) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from fund_members where user_id = uid and active) then return 'not_member'; end if;
  insert into inventory_ai_usage (user_id, day, count) values (uid, p_day, 0) on conflict do nothing;
  update inventory_ai_usage set count = count + 1 where user_id = uid and day = p_day and count < p_limit;
  if not found then return 'daily_limit'; end if;
  return 'ok';
end $$;
revoke all on function inventory_ai_take_quota(date, int) from public, anon;
grant execute on function inventory_ai_take_quota(date, int) to authenticated;
