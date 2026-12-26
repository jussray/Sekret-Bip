import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as verifier from '../scripts/verify-public-web-config.mjs';

const publicConfig = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://synthetic.invalid',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'synthetic-public-key',
  EXPO_PUBLIC_BACKEND_URL: 'https://synthetic-api.invalid',
};
const tokenName = 'EXPO_PUBLIC_CONTROL_ROOM_LOCAL_TOKEN';
const agentName = 'EXPO_PUBLIC_CONTROL_ROOM_LOCAL_AGENT_URL';
const marker = 'synthetic-local-agent-marker';
const fixedError = 'PUBLIC_WEB_LOCAL_AGENT_CONFIG_FORBIDDEN';

function fixture() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'bip-public-web-preflight-'));
  fs.mkdirSync(path.join(cwd, 'dist'));
  fs.writeFileSync(path.join(cwd, 'dist', 'index.js'), JSON.stringify(publicConfig));
  return cwd;
}

function fixedDiagnostic(error) {
  return error instanceof Error && error.message === fixedError && !error.message.includes(marker);
}

test('existing release verification rejects a configured local-agent bearer or endpoint without echoing values', () => {
  for (const [name, value] of [[tokenName, marker], [agentName, 'https://synthetic-agent.invalid']]) {
    const cwd = fixture();
    assert.throws(() => verifier.verifyPublicWebConfig('dist', { cwd, env: { ...publicConfig, [name]: value } }), fixedDiagnostic);
  }
});

test('production preflight rejects development credential and endpoint in all dotenv production candidates', () => {
  for (const file of ['.env', '.env.local', '.env.production', '.env.production.local']) {
    for (const name of [tokenName, agentName]) {
      const cwd = fixture();
      fs.writeFileSync(path.join(cwd, file), `export ${name}="${marker}"\n`);
      assert.throws(() => verifier.verifyNoLocalAgentPublicConfig({ cwd, env: {} }), fixedDiagnostic);
    }
  }
});

test('production public verifier accepts clean values and explicitly empty settings; ignores development-only config', () => {
  const cwd = fixture();
  fs.writeFileSync(path.join(cwd, '.env.development'), `${tokenName}=${marker}\n${agentName}=${marker}\n`);
  fs.writeFileSync(path.join(cwd, '.env.production'), `${tokenName}=\n${agentName}=""\n`);
  assert.doesNotThrow(() => verifier.verifyNoLocalAgentPublicConfig({ cwd, env: { [tokenName]: '', [agentName]: '' } }));
  assert.deepEqual(verifier.verifyPublicWebConfig('dist', { cwd, env: publicConfig }).verifiedNames, Object.keys(publicConfig));
});

test('production bundle commands execute the local-agent config preflight before Expo export; dev launcher preserved', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  for (const name of ['build:web', 'verify:bundle']) {
    const command = pkg.scripts[name];
    assert.match(command, /^node scripts\/verify-public-web-config\.mjs --preflight && (?:npx )?expo export /);
  }
  assert.doesNotMatch(pkg.scripts['control-room:dev'], /--preflight|verify-public-web-config/);
});

test('production dotenv preflight rejects symlinks, nonregular layers and ambiguous roots', () => {
  const externalFixture = fixture();
  const target = path.join(externalFixture, 'synthetic-unrelated.env');
  fs.writeFileSync(target, '# unrelated synthetic fixture\n');
  const cwd = fixture();
  fs.symlinkSync(target, path.join(cwd, '.env.production'));
  assert.throws(() => verifier.verifyNoLocalAgentPublicConfig({ cwd, env: {} }), /PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE/);

  const dangling = fixture();
  fs.symlinkSync(path.join(externalFixture, 'missing.env'), path.join(dangling, '.env.local'));
  assert.throws(() => verifier.verifyNoLocalAgentPublicConfig({ cwd: dangling, env: {} }), /PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE/);

  const directory = fixture();
  fs.mkdirSync(path.join(directory, '.env.production.local'));
  assert.throws(() => verifier.verifyNoLocalAgentPublicConfig({ cwd: directory, env: {} }), /PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE/);

  assert.throws(() => verifier.verifyNoLocalAgentPublicConfig({ cwd: '.', env: {} }), /PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE/);
  assert.throws(() => verifier.verifyNoLocalAgentPublicConfig({ cwd: cwd + '/../' + path.basename(cwd), env: {} }), /PUBLIC_WEB_LOCAL_AGENT_ENV_UNREADABLE/);
});

test('public verifier command emits only fixed diagnostics without directory names or configuration values', () => {
  const cwd = fixture();
  const script = fileURLToPath(new URL('../scripts/verify-public-web-config.mjs', import.meta.url));
  const preflight = spawnSync(process.execPath, [script, '--preflight'], { cwd, env: publicConfig, encoding: 'utf8' });
  assert.equal(preflight.status, 0);
  assert.equal(preflight.stdout.trim(), 'PUBLIC_WEB_LOCAL_AGENT_PREFLIGHT_PASSED');
  const verified = spawnSync(process.execPath, [script, 'dist'], { cwd, env: publicConfig, encoding: 'utf8' });
  assert.equal(verified.status, 0);
  assert.equal(verified.stdout.trim(), 'PUBLIC_WEB_CONFIG_VERIFIED');
  const rejected = spawnSync(process.execPath, [script, '--preflight'], { cwd, env: { ...publicConfig, [tokenName]: marker }, encoding: 'utf8' });
  assert.notEqual(rejected.status, 0);
  assert.doesNotMatch(rejected.stdout + rejected.stderr, new RegExp(marker));
  assert.match(rejected.stderr, /PUBLIC_WEB_LOCAL_AGENT_CONFIG_FORBIDDEN/);
});

test('required public config still resolves from the production dotenv layer without returning unrelated values', () => {
  const cwd = fixture();
  fs.writeFileSync(path.join(cwd, '.env.production'), [
    ...Object.entries(publicConfig).map(([name, value]) => `${name}="${value}"`),
    'UNRELATED_SYNTHETIC_VALUE=synthetic-not-public',
  ].join('\n'));
  assert.deepEqual(verifier.verifyNoLocalAgentPublicConfig({ cwd, env: {} }), publicConfig);
  assert.deepEqual(verifier.verifyPublicWebConfig('dist', { cwd, env: {} }).verifiedNames, Object.keys(publicConfig));
});
