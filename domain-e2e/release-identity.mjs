const exactSha = /^[0-9a-f]{40}$/;
const webOrigins = new Set(['https://sekretbip.net', 'https://app.sekretbip.net']);
const apiOrigin = 'https://api.sekretbip.net';

export function releaseProbeUrl(surface, origin) {
  if (surface === 'frontend-marker' && webOrigins.has(origin))
    return new URL('/.well-known/sekret-release.json', origin).href;
  if (surface === 'api-health' && origin === apiOrigin)
    return new URL('/health', origin).href;
  throw new Error('Release probe is not an approved Bip production surface');
}

export function verifyReleaseIdentity({surface, origin, expectedSha, payload}) {
  releaseProbeUrl(surface, origin);
  if (!exactSha.test(expectedSha ?? '')) throw new Error('Exact current-main SHA is required');
  if (!payload || typeof payload !== 'object') throw new Error('Missing release identity');
  if (surface === 'frontend-marker') {
    if (payload.schemaVersion !== 2 || payload.app !== 'sekret-bip' || payload.surface !== 'web-front-door' ||
        payload.environment !== 'production' || payload.branch !== 'main' ||
        payload.canonicalUrl !== 'https://sekretbip.net' || payload.commitSha !== expectedSha)
      throw new Error('Frontend marker does not identify the exact production Bip commit');
  } else if (payload.ok !== true || payload.releaseSha !== expectedSha || payload.version?.tag !== expectedSha) {
    throw new Error('API health does not identify the exact healthy production Bip commit');
  }
}
