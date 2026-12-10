-- 014：支出憑證照片。可重複執行。
-- 照片放私有 bucket fund-vouchers，路徑存在 fund_expenses.photo_path；登入者可看，會計可上傳／刪除。
alter table fund_expenses add column if not exists photo_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fund-vouchers', 'fund-vouchers', false, 2000000, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "fund_vouchers_read" on storage.objects;
create policy "fund_vouchers_read" on storage.objects for select to authenticated
  using (bucket_id = 'fund-vouchers');

drop policy if exists "fund_vouchers_insert" on storage.objects;
create policy "fund_vouchers_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'fund-vouchers' and public.fund_is_accountant());

drop policy if exists "fund_vouchers_delete" on storage.objects;
create policy "fund_vouchers_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'fund-vouchers' and public.fund_is_accountant());
