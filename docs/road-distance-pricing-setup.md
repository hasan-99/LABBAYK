# Road-distance pricing: one-time setup

1. Free key: create an account at https://openrouteservice.org/dev/#/signup and copy the API key (free tier: ~2000 directions/day, 40/min).
2. Save it as a secret and deploy the function:
   ```
   supabase secrets set ORS_API_KEY=<the key>
   supabase functions deploy price-store-order
   ```
3. Apply, in order, `supabase/migrations/20261211100000_store_distance_pricing_and_locations.sql` and `20261211110000_road_distance_pricing.sql`.
4. Make sure `pg_cron` is on (Database > Extensions). Without it the apps trigger the safety sweep themselves.

What happens if something is missing:
- No key, quota used up, routing service down or slow (5 s limit): the order is priced from straight-line distance x 1.3 ("تقريبية" in the apps).
- Function not deployed or the customer's phone lost the connection right after sending: the database sweep prices the order within about a minute.
- Shop or home without a pin: the order goes to the administrators exactly as before.
