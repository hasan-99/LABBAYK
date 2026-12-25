-- A shop order its shop already accepted: no «عم نفتش على سائق» notification to the customer.
--
-- The customer was just told the shop accepted and is preparing the order. When the administration then sends the
-- order to drivers again (a re-dispatch, or picking another driver), the customer got a second notification,
-- «عم نفتش على سائق», right after it, as if the shop had not answered.
--
-- From now on that one notification is not written for an order that has a shop and whose shop is preparing it or
-- has it ready. Everything else is as before: ordinary orders, shop orders whose shop takes no part, and every other
-- notification of a shop order. Nothing stored is changed and nothing is sent by this file.
--
-- The function is patched in place (one line added after a line it already has), so whatever else it holds on this
-- database stays. Safe to run more than once; if the line it looks for is not there, it changes nothing and says so.

do $$
declare
  v_def text;
  v_anchor constant text := 'if new.event_type = ''purchase_completed'' and v_order.store_id is not null then return new; end if;';
  v_line constant text := 'if new.event_type = ''offers_dispatched'' and v_order.store_id is not null and v_order.store_status in (''preparing'', ''ready'') then return new; end if;';
begin
  if pg_catalog.to_regprocedure('private.notify_order_event()') is null then
    raise notice 'private.notify_order_event() is not here, nothing changed';
    return;
  end if;
  v_def := pg_catalog.pg_get_functiondef('private.notify_order_event()'::regprocedure);
  if pg_catalog.strpos(v_def, v_line) > 0 then
    raise notice 'already there, nothing changed';
    return;
  end if;
  if pg_catalog.strpos(v_def, v_anchor) = 0 then
    raise notice 'the line to add after was not found, nothing changed';
    return;
  end if;
  v_def := pg_catalog.replace(v_def, v_anchor,
    v_anchor || E'\n  -- A shop order its shop already accepted: the customer knows the shop is preparing it.\n  ' || v_line);
  execute v_def;
end $$;

-- check (read only): must say ok
select case when pg_catalog.pg_get_functiondef('private.notify_order_event()'::regprocedure) like '%''offers_dispatched'' and v_order.store_id is not null%' then 'ok: the line is in' else 'NOT added' end as result;
