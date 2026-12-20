import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

const vscode = readJson('.vscode/mcp.json');
const cursor = readJson('.cursor/mcp.json');
const routing = readJson('config/mcp-skill-routing.json');

const cloudflareServers = [
  'cloudflare',
  'cloudflare-docs',
  'cloudflare-bindings',
  'cloudflare-builds',
  'cloudflare-observability',
];

test('VS Code and Cursor use their supported MCP root keys', () => {
  assert.ok(vscode.servers && typeof vscode.servers === 'object');
  assert.equal(vscode.mcpServers, undefined);
  assert.ok(cursor.mcpServers && typeof cursor.mcpServers === 'object');
});

test('every IDE Cloudflare MCP is present in both clients', () => {
  for (const name of cloudflareServers) {
    assert.ok(vscode.servers[name], `VS Code missing ${name}`);
    assert.ok(cursor.mcpServers[name], `Cursor missing ${name}`);
  }
});

test('mutation-capable Cloudflare MCPs activate Bip guardrail skills', () => {
  for (const name of ['cloudflare', 'cloudflare-bindings']) {
    const skills = routing.servers[name]?.skills ?? [];
    assert.ok(skills.includes('bip-worker-guardian'), `${name} must load bip-worker-guardian`);
    assert.ok(skills.includes('bip-privacy-redteam'), `${name} must load bip-privacy-redteam`);
    assert.ok(skills.includes('bip-release-gate'), `${name} must load bip-release-gate`);
    assert.match(routing.servers[name]?.boundary ?? '', /explicit founder approval/i);
  }
});

test('Resend is opt-in and requires privacy-safe onboarding skills', () => {
  const server = readJson('opencode.json').mcp.resend;
  assert.deepEqual(server, { type: 'remote', url: 'https://mcp.resend.com/mcp', enabled: false });
  const route = routing.servers.resend;
  for (const skill of ['bip-repo-truth', 'bip-auth-onboarding', 'bip-privacy-redteam', 'bip-supabase-guardian', 'bip-release-gate']) {
    assert.ok(route?.skills.includes(skill), `Resend must load ${skill}`);
  }
  assert.match(route?.boundary ?? '', /redacted metadata only/);
  assert.match(route?.boundary ?? '', /Never request raw provider logs/);
  const docs = readFileSync('docs/RESEND_MCP.md', 'utf8');
  assert.match(docs, /Never request raw provider logs/);
  assert.match(docs, /do not invoke that tool/);
  assert.doesNotMatch(docs, /verification and request logs/);
});

test('Committed MCP config rejects unexpected launch and transport settings', (t) => {
  const fixture = mkdtempSync(join(tmpdir(), 'bip-mcp-config-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const files = ['.mcp.json', '.vscode/mcp.json', '.cursor/mcp.json', 'config/mcp-skill-routing.json', 'opencode.json'];
  const skillNames = new Set([...routing.alwaysLoad, ...Object.values(routing.servers).flatMap((entry) => entry.skills)]);
  for (const name of skillNames) files.push(`.agents/skills/${name}/SKILL.md`);
  for (const file of files) {
    const target = join(fixture, file);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(file, target);
  }
  const example = readJson('.mcp.example.json');
  const target = join(fixture, '.mcp.example.json');
  const run = () => spawnSync(process.execPath, [resolve('scripts/verify-mcp-config.mjs')], {
    cwd: fixture,
    encoding: 'utf8',
  });

  writeFileSync(target, JSON.stringify(example));
  const baseline = run();
  assert.equal(baseline.status, 0, baseline.stderr);

  const args = structuredClone(example);
  args.mcpServers['bright-data'].args.push('--unexpected');
  writeFileSync(target, JSON.stringify(args));
  const badArgs = run();
  assert.notEqual(badArgs.status, 0);
  assert.match(badArgs.stderr, /without extra arguments/);

  const env = structuredClone(example);
  env.mcpServers['bright-data'].env.UNEXPECTED = 'fixture-only';
  writeFileSync(target, JSON.stringify(env));
  const badEnv = run();
  assert.notEqual(badEnv.status, 0);
  assert.match(badEnv.stderr, /bright-data env must contain exactly/);

  // Both GitHub header maps must contain only the two approved headers.
  writeFileSync(target, JSON.stringify(example));
  for (const relative of ['.mcp.json', '.mcp.example.json']) {
    const file = join(fixture, relative);
    const original = readJson(relative);
    const altered = structuredClone(original);
    altered.mcpServers.github.headers['X-Example-Fixture'] = 'fixture-only';
    writeFileSync(file, JSON.stringify(altered));
    const result = run();
    assert.notEqual(result.status, 0, relative);
    assert.match(result.stderr, /github headers must contain exactly/);
    writeFileSync(file, JSON.stringify(original));
    assert.equal(run().status, 0);
  }

  // IDE Cloudflare entries are URL-only: extra launch or transport keys must not
  // silently pass the committed-config verifier.
  writeFileSync(target, JSON.stringify(example));
  for (const [relative, rootKey] of [
    ['.vscode/mcp.json', 'servers'],
    ['.cursor/mcp.json', 'mcpServers'],
  ]) {
    const original = readJson(relative);
    const file = join(fixture, relative);
    for (const extra of [
      { command: 'fixture-only' },
      { args: ['fixture-only'] },
      { unexpected: 'fixture-only' },
    ]) {
      const altered = structuredClone(original);
      Object.assign(altered[rootKey].cloudflare, extra);
      writeFileSync(file, JSON.stringify(altered));
      const result = run();
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /cloudflare must contain exactly: url/);
    }
    writeFileSync(file, JSON.stringify(original));
    assert.equal(run().status, 0);
  }

});
