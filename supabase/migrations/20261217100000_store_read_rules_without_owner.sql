-- Shops and their items are shown to customers by the «ظاهر» switch alone.
--
-- The live database had read rules on stores and store_items that also asked for a "customer ready owner"
-- (private.store_has_customer_ready_owner). That function and those rules are not in this repository; they were
-- added to the database directly. Since 20261216130000 a shop has no owner, so a shop the administrator switched
-- to «ظاهر» stayed hidden from customers (admin: 12 shown, customer: 11).
--
-- This puts the three read rules back to what 20261206120000 defines. Nothing is deleted: the extra function is
-- left in place, unused, like the other owner functions. Safe to run more than once.

drop policy if exists stores_read on public.stores;
create policy stores_read on public.stores for select to authenticated
  using (visible or (select private.is_admin()));

drop policy if exists store_items_read on public.store_items;
create policy store_items_read on public.store_items for select to authenticated
  using ((select private.is_admin()) or exists (select 1 from public.stores s where s.id = store_id and s.visible));

drop policy if exists store_offers_read on public.store_offers;
create policy store_offers_read on public.store_offers for select to authenticated
  using ((select private.is_admin()) or (
    active and (ends_at is null or ends_at > now())
    and exists (select 1 from public.stores s where s.id = store_id and s.visible)));
