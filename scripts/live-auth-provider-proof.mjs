import { createHash, timingSafeEqual } from 'node:crypto';

// Hash the normalized fixture identities to equal-length buffers before comparison.
// The proof must not expose the expected identity through a direct string comparison.
function matchesFixtureIdentity(actual, expected) {
  const digest = (email) => createHash('sha256').update(email.trim().toLowerCase(), 'utf8').digest();
  return timingSafeEqual(digest(actual), digest(expected));
}

/**
 * Confirm a password-grant response belongs to the controlled fixture.
 * Never return or log the token, raw response body, or identity.
 */
export function isMatchingPasswordGrant(status, body, expectedEmail) {
  if (status !== 200 || !body || typeof body !== 'object') return false;
  if (typeof expectedEmail !== 'string' || !expectedEmail.trim()) return false;
  const user = body.user;
  return typeof body.access_token === 'string' && body.access_token.trim().length > 0
    && !!user && typeof user.id === 'string' && user.id.trim().length > 0
    && user.is_anonymous !== true
    && typeof user.email === 'string'
    && matchesFixtureIdentity(user.email, expectedEmail);
}
