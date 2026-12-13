// Keeps people signed in when renewing the login fails for a reason that says nothing about the login.
//
// When the saved access token has expired, Supabase Auth renews it with the refresh token. If that
// renewal gets any answer it does not class as temporary, it deletes the session and the app shows the
// sign-in screen. Only 5xx answers and failed requests count as temporary, so a 429 (too many requests,
// common when many phones share one carrier address), a 403 or an HTML page from a network filter or
// captive portal, or a cut-off reply all signed people out.
//
// This guard lets through only the answers that really end a session (the server says the refresh
// token or the session is no longer valid) and successful ones. Every other answer to a renewal is
// turned into a failed request, which Auth treats as temporary: it keeps the session and tries again.

// Error codes Supabase Auth returns when the session can no longer be renewed.
const SESSION_ENDED_CODES = new Set([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_not_found',
  'session_expired',
  'user_not_found',
  'user_banned',
]);

export function isRefreshRequest(input: unknown): boolean {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as { url?: unknown } | null)?.url;
  return typeof url === 'string' && url.includes('/auth/v1/token') && url.includes('grant_type=refresh_token');
}

/** True when this answer to a renewal means the session is really over (so signing out is right). */
export function refreshAnswerEndsSession(status: number, bodyText: string): boolean {
  if (status !== 400 && status !== 401 && status !== 403 && status !== 404) return false;
  let body: unknown;
  try { body = JSON.parse(bodyText); } catch { return false; }
  if (!body || typeof body !== 'object') return false;
  const value = body as { code?: unknown; error_code?: unknown; error?: unknown; error_description?: unknown; msg?: unknown };
  for (const code of [value.error_code, value.code]) if (typeof code === 'string' && SESSION_ENDED_CODES.has(code)) return true;
  // Older Auth servers answer an invalid refresh token with an OAuth-style body and no code.
  if (value.error === 'invalid_grant') return true;
  const text = [value.error_description, value.msg].filter((part) => typeof part === 'string').join(' ');
  return /invalid refresh token|refresh token (not found|already used)/i.test(text);
}

export class RefreshTemporarilyFailedError extends TypeError {
  constructor(status: number) {
    super(`Login renewal failed temporarily (HTTP ${status})`);
    this.name = 'RefreshTemporarilyFailedError';
  }
}

export const guardRefreshFetch = (baseFetch: typeof fetch): typeof fetch => async (input, init) => {
  const response = await baseFetch(input, init);
  if (response.ok || !isRefreshRequest(input)) return response;
  let bodyText = '';
  try { bodyText = await response.clone().text(); } catch { /* unreadable body: treat as temporary */ }
  if (refreshAnswerEndsSession(response.status, bodyText)) return response;
  throw new RefreshTemporarilyFailedError(response.status);
};
