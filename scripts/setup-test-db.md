# 測試資料庫設定紀錄（AI 記帳助理）

測試專案：`bhleg-inventory-test`（ref 開頭 `yibo`，ap-northeast-1）。正式專案 ref 開頭 `ojdl`。
所有密碼、金鑰只放在本機 `.env.development.local`（已被 git 忽略）；`next dev` 會自動讀它，所以本機開發一律連測試庫。

## 建立步驟（2026-12-09）

1. `npx supabase projects create bhleg-inventory-test --org-id <正式同 org> --region ap-northeast-1 --db-password <隨機> --yes`
2. 連線：session pooler `aws-0-ap-northeast-1.pooler.supabase.com:5432`，使用者 `postgres.<ref>`；字串存成 `.env.development.local` 的 `SUPABASE_DB_URL`。
   每次執行前先確認 ref 為 `yibo…`。
3. 先建正式庫在 fund 遷移之外的基本表（見下方 SQL），再依序 `node --env-file=.env.development.local scripts/psql.cjs -f supabase/fund/0NN_*.sql`（001–012）。
4. `npx supabase functions deploy login-with-name --remote=<test ref> --use-api --yes`（verify_jwt 與正式相同為 true）。
5. `node --experimental-strip-types --env-file=.env.development.local scripts/import-ledger.ts --reset` → `IMPORT OK`。
   2026-12-09 匯入的是 repo 內的總表 CSV（到第 885 列，2026-11-03，最終值 1627），不是正式庫最新的 929 列。
6. 用 service key 以 admin API 建兩個帳號：「測試會計」（`fund_roles` = accountant）、「測試成員」。密碼只在 `.env.development.local`。
7. Vercel：`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY` 的 **Preview** 值改成測試專案；Production 不動。

## 基本表 SQL（正式庫中不屬於 supabase/fund 的部分）

```sql
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null unique constraint name_length check (char_length(name) >= 3),
  created_at timestamptz default now()
);
alter table public.profiles enable row level security;
create policy "Public profiles are viewable by everyone." on public.profiles for select using (true);
create policy "Users can insert their own profile." on public.profiles for insert with check (auth.uid() = id);
create policy "Users can update own profile." on public.profiles for update using (auth.uid() = id);

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name) values (new.id, new.raw_user_meta_data->>'name');
  return new;
end; $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create table if not exists public.items (
  id bigserial primary key,
  name text not null, category text not null, stock numeric not null default 0, unit text not null,
  is_regular_item boolean not null default false, low_stock_threshold numeric, location text, notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.items enable row level security;
create policy "authenticated select items" on public.items for select to authenticated using (true);
create policy "authenticated insert items" on public.items for insert to authenticated with check (true);
create policy "authenticated update items" on public.items for update to authenticated using (true) with check (true);
create or replace function public.update_updated_at_column() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
create trigger update_items_updated_at before update on public.items for each row execute function public.update_updated_at_column();

create table if not exists public.records (
  id bigserial primary key,
  item_id bigint not null references public.items(id) on delete cascade,
  type text not null check (type in ('in', 'out')),
  quantity numeric not null, reason text not null, stock_after numeric not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  image_urls text[] default '{}'
);
alter table public.records enable row level security;
create policy "authenticated select records" on public.records for select to authenticated using (true);
create policy "authenticated insert records" on public.records for insert to authenticated with check (true);
```

## 庫存 AI（2026-12-16）

依序套用 `supabase/inventory/0NN_*.sql`，再跑檢查（全部在交易內、最後 rollback，不留資料；需要至少一位已綁定且在籍的成員）：

```sh
node --env-file=.env.development.local scripts/psql.cjs -f supabase/inventory/001_inventory_ai.sql
node --env-file=.env.development.local scripts/psql.cjs -f supabase/inventory/001_check.sql   # 最後印出 INVENTORY CHECK OK
```
