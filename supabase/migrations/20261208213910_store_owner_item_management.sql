-- Store owners may manage only the catalog items belonging to their linked store.
-- The admin-wide policy remains in place for staff management.
create policy store_items_owner_insert on public.store_items
  for insert to authenticated
  with check ((select private.is_store_owner(store_id)));

create policy store_items_owner_update on public.store_items
  for update to authenticated
  using ((select private.is_store_owner(store_id)))
  with check ((select private.is_store_owner(store_id)));

create policy store_items_owner_delete on public.store_items
  for delete to authenticated
  using ((select private.is_store_owner(store_id)));
