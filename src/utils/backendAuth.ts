/**
 * src/utils/backendAuth.ts
 *
 * Resolves the bearer credential for Cloudflare Worker backend calls.
 *
 * Preference order:
 *   1. The signed-in user's Supabase access token (per-user JWT auth) — the
 *      Worker verifies it against the Supabase JWKS and keys rate limits by user.
 *   2. No hosted backend credential when a permanent session is unavailable.
 *
 * Firebase App Check is an independent app-attestation header. It never
 * replaces the bearer credential, creates identity, or grants authorization.
 *
 * This is the single place the token policy lives; every call site uses
 * backendAuthHeaders(). Kept separate from env.ts to avoid a circular import
 * (this module depends on the Supabase client, which depends on env.ts).
 */
import { getAppCheckToken } from '@/services/appCheckToken';
import { getSupabase } from './supabase';
import { backendHeaders } from './env';

/** Resolve only a signed-in, permanent account session. */
export async function resolveBackendToken(): Promise<string> {
  try {
    const supabase = getSupabase();
    if (supabase) {
      const { data, error } = await supabase.auth.getSession();
      const session = data.session;
      if (!error && session?.user && session.user.is_anonymous !== true && session.access_token) {
        return session.access_token;
      }
    }
  } catch {
    // Log a fixed code only; session and provider details must not leave this boundary.
    console.warn('BACKEND_SESSION_LOOKUP_FAILED');
    return '';
  }
  return '';
}

/** Backend request headers with auth plus optional, independent App Check attestation. */
export async function backendAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const [token, appCheckToken] = await Promise.all([
    resolveBackendToken(),
    getAppCheckToken(),
  ]);
  const headers = backendHeaders(token, extra);
  if (appCheckToken) headers['X-Firebase-AppCheck'] = appCheckToken;
  return headers;
}
