-- Product photos are public catalogue content. Store owners can upload and remove
-- files only within the folder for a store they own; customers can read public images.
alter table public.store_items
  add column image_path text
  check (image_path is null or (char_length(image_path) <= 180 and left(image_path, 1) <> '/' and strpos(image_path, '..') = 0));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-item-images', 'store-item-images', true, 1000000, array['image/jpeg'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy store_item_images_owner_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'store-item-images'
    and exists (
      select 1 from public.stores s
      where s.id::text = split_part(storage.objects.name, '/', 1)
        and (select private.is_store_owner(s.id))
    )
  );

create policy store_item_images_owner_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'store-item-images'
    and exists (
      select 1 from public.stores s
      where s.id::text = split_part(storage.objects.name, '/', 1)
        and (select private.is_store_owner(s.id))
    )
  );
