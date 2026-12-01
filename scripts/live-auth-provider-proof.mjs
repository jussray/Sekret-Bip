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
    && user.email.trim().toLowerCase() === expectedEmail.trim().toLowerCase();
}
