-- Signed-in users could not reach the private schema on the live database
-- ("permission denied for schema private"), so every public wrapper that calls a private
-- function failed for them: admin names, driver wallet balances and the rest.
-- The first migration grants this; this puts it back where it went missing.
-- Usage alone gives no access: each private function keeps its own execute grants.
grant usage on schema private to authenticated, service_role;

notify pgrst, 'reload schema';
