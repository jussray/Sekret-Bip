import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const manifest = JSON.parse(fs.readFileSync('.control-room/repository.manifest.json', 'utf8'));

test('control room requires production authorization-boundary evidence', () => {
  const capability = manifest.capabilities.find(
    (candidate) => candidate.id === 'production-authorization-boundary',
  );
  assert.ok(capability, 'production authorization-boundary capability must be registered');
  assert.equal(capability.status, 'active');
  assert.deepEqual(
    [...capability.requiredSignals].sort(),
    ['rls-audit', 'runtime-truth'].sort(),
  );
  for (const path of [
    'scripts/verify-supabase-production-schema.mjs',
    'scripts/publish-production-release-observation.mjs',
    'supabase/migrations/20260824223800_restore_circle_authenticated_policy_roles.sql',
    'supabase/migrations/20261204230802_harden_remaining_public_identity_policy_roles.sql',
    'test/supabase-social-rls-runtime-witness.test.mjs',
  ]) {
    assert.ok(capability.evidencePaths.includes(path), `missing production auth evidence path: ${path}`);
  }
});
