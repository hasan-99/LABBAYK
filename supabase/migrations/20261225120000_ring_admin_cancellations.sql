-- Admin cancellation must ring the drivers who have the order or an open offer.
-- Keep the existing dispatch function and add this event to its urgent event set.
do $$
declare
  v_def text;
  v_anchor constant text := '''offer_received'', ''order_waiting_price''';
  v_updated constant text := '''offer_received'', ''order_waiting_price'', ''admin_cancelled''';
begin
  if pg_catalog.to_regprocedure('private.dispatch_expo_push_for_notification()') is null then
    raise exception 'private.dispatch_expo_push_for_notification() not found';
  end if;

  v_def := pg_catalog.pg_get_functiondef('private.dispatch_expo_push_for_notification()'::regprocedure);
  if pg_catalog.strpos(v_def, v_updated) > 0 then
    return;
  end if;
  if pg_catalog.strpos(v_def, v_anchor) = 0 then
    raise exception 'Urgent notification event anchor not found; no function changed';
  end if;

  v_def := pg_catalog.replace(v_def, v_anchor, v_updated);
  execute v_def;
end $$;

do $$
begin
  if pg_catalog.strpos(
       pg_catalog.pg_get_functiondef('private.dispatch_expo_push_for_notification()'::regprocedure),
       '''admin_cancelled''') = 0 then
    raise exception 'admin_cancelled was not added to urgent notifications';
  end if;
end $$;
