// Tells a "this column/table does not exist yet" answer (an older database) apart from a network
// failure or timeout. Retrying with fewer columns only helps the first; on a weak connection the
// retries just repeat the same slow request.
export function isSchemaError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  if (code === '42703' || code === '42P01' || code === 'PGRST204' || code === 'PGRST200' || code === 'PGRST202' || code === 'PGRST205') return true;
  const message = (error.message ?? '').toLowerCase();
  if (/network|fetch|timeout|timed out|aborted|abort/.test(message)) return false;
  return /column|relationship|schema cache|does not exist/.test(message);
}

// A request that failed because the phone could not reach the server (as opposed to the server saying no).
export function isNetworkError(error: unknown): boolean {
  if (!error) return false;
  const value = error as { name?: string; message?: string; status?: number; code?: string };
  if (value.name === 'AuthRetryableFetchError' || value.name === 'AbortError' || value.name === 'TypeError') return true;
  if (value.status === 0) return true;
  const message = String(value.message ?? '').toLowerCase();
  return /network request failed|failed to fetch|network|timed out|timeout|aborted|fetch/.test(message);
}
