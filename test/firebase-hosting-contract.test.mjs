import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('Firebase Hosting serves the existing Expo web export as an alternate static host', () => {
  const firebase = JSON.parse(read('firebase.json'));
  const aliases = JSON.parse(read('.firebaserc'));

  assert.deepEqual(Object.keys(firebase), ['hosting']);
  assert.equal(firebase.hosting.public, 'dist');
  assert.deepEqual(firebase.hosting.rewrites, [{ source: '**', destination: '/index.html' }]);
  assert.equal(aliases.projects.default, 'sekretbip-7e2b1');
});

test('Firebase Hosting config cannot replace canonical Cloudflare frontend or API authority', () => {
  const firebase = JSON.parse(read('firebase.json'));
  const eas = JSON.parse(read('eas.json'));
  const ownership = read('docs/CLOUDFLARE_OWNERSHIP.md');

  const stringValues = [];
  const visit = value => {
    if (typeof value === 'string') stringValues.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  visit(firebase);
  for (const value of stringValues) {
    let hostname = null;
    try { hostname = new URL(value).hostname.toLowerCase(); } catch {}
    if (!hostname) {
      try { hostname = new URL(`https://${value}`).hostname.toLowerCase(); } catch {}
    }
    assert.notEqual(hostname, 'app.sekretbip.net');
    assert.notEqual(hostname, 'api.sekretbip.net');
  }
  assert.equal(eas.build.development.env.EXPO_PUBLIC_BACKEND_URL, 'https://api.sekretbip.net');
  assert.equal(eas.build['parent-development'].env.EXPO_PUBLIC_BACKEND_URL, 'https://api.sekretbip.net');
  assert.equal(eas.build.production.env.EXPO_PUBLIC_BACKEND_URL, 'https://api.sekretbip.net');
  assert.equal(eas.build['parent-production'].env.EXPO_PUBLIC_BACKEND_URL, 'https://api.sekretbip.net');
  assert.ok(ownership.includes('`sekret-bip` — Cloudflare Pages frontend project'));
  assert.ok(ownership.includes('`sekret-backend` — canonical public API/front-door'));
});
