-- A wide cover photo per store, shown on the store's card and at the top of its page.
-- Like the logo: one nullable column and one public image bucket. Only administrators can add,
-- replace or remove covers (store owners only see them). A store without a cover keeps its
-- drawn colour and icons. Safe to run more than once.

alter table public.stores
  add column if not exists cover_path text
  check (cover_path is null or (char_length(cover_path) <= 160 and cover_path !~ '(^/|\.\.)'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-covers', 'store-covers', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists store_covers_admin_insert on storage.objects;
drop policy if exists store_covers_admin_update on storage.objects;
drop policy if exists store_covers_admin_delete on storage.objects;
create policy store_covers_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-covers' and (select private.is_admin()));
create policy store_covers_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'store-covers' and (select private.is_admin()))
  with check (bucket_id = 'store-covers' and (select private.is_admin()));
create policy store_covers_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-covers' and (select private.is_admin()));

notify pgrst, 'reload schema';
