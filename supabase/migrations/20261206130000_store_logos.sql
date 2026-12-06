-- Optional store logo. Additive: one nullable column and one public image bucket.
-- Logos are not sensitive (they are shown to every customer), so the bucket is public-read and
-- only administrators can add, replace or remove files. A store without a logo keeps its icon.

alter table public.stores
  add column logo_path text
  check (logo_path is null or (char_length(logo_path) <= 160 and logo_path !~ '(^/|\.\.)'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-logos', 'store-logos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy store_logos_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-logos' and (select private.is_admin()));
create policy store_logos_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'store-logos' and (select private.is_admin()))
  with check (bucket_id = 'store-logos' and (select private.is_admin()));
create policy store_logos_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-logos' and (select private.is_admin()));
