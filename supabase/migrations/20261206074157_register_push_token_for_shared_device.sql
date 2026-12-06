-- An Expo token belongs to a device, not to an account. When another account
-- signs in on the same device, the old row is invisible to the caller's RLS
-- policy, so the upsert in this validated RPC cannot transfer the token.
-- The function only writes the caller's auth.uid() and validates token/platform.
alter function public.register_push_token(text, text) security definer;
revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;
