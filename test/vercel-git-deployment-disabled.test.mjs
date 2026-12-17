import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const config = JSON.parse(
  readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'),
);
const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);

test('disables automatic Vercel Git deployments', () => {
  assert.equal(config?.git?.deploymentEnabled, false);
});

test('keeps canonical web and API deploy commands on Cloudflare', () => {
  assert.match(pkg.scripts['deploy:web:production'], /wrangler pages deploy dist --project-name sekret-bip --branch main/);
  assert.match(pkg.scripts['deploy:api:production'], /deploy-cloudflare-worker\.mjs/);
});

const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));

test('keeps retired Vercel build and analytics dependencies out of the release package', () => {
  assert.equal(Object.hasOwn(pkg.scripts, 'vercel-build'), false);
  assert.equal(Object.hasOwn(pkg.dependencies, '@vercel/analytics'), false);
  assert.equal(Object.hasOwn(lock.packages[''].dependencies, '@vercel/analytics'), false);
  assert.equal(Object.hasOwn(lock.packages, 'node_modules/@vercel/analytics'), false);
});

test('documents the canonical API without a public shared bearer', () => {
  const example = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
  assert.match(example, /^EXPO_PUBLIC_BACKEND_URL=https:\/\/api\.sekretbip\.net$/m);
  assert.doesNotMatch(example, /^EXPO_PUBLIC_BACKEND_TOKEN=/m);
});
