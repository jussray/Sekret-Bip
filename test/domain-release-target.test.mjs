import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveReleaseTarget} from '../domain-e2e/resolve-release-target.mjs';

function fixture() {
  const cwd = mkdtempSync(join(tmpdir(), 'bip-release-target-'));
  const git = (...args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'synthetic@example.invalid');
  git('config', 'user.name', 'Synthetic fixture');
  const commit = (path, content) => {
    mkdirSync(join(cwd, path, '..'), {recursive: true});
    writeFileSync(join(cwd, path), content);
    git('add', '--', path);
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  const release = commit('scripts/classify-production-impact.mjs', `export function classifyProductionImpact(paths) {
    const productionPaths = paths.filter(path => !path.startsWith('docs/'));
    return {productionImpact: productionPaths.length > 0 || paths.length === 0,
      reason: productionPaths.length || !paths.length ? 'production-or-unknown-path' : 'verified-non-production-only',
      productionPaths, nonProductionPaths: paths.filter(path => !productionPaths.includes(path))};
  }`);
  const observe = (sha = release) => async (url, options) => {
    assert.equal(options.redirect, 'error');
    const payload = new URL(url).hostname === 'api.sekretbip.net'
      ? {ok:true, releaseSha:sha}
      : {schemaVersion:2, app:'sekret-bip', surface:'web-front-door', environment:'production', branch:'main', canonicalUrl:'https://sekretbip.net', commitSha:sha};
    return Response.json(payload);
  };
  return {cwd, git, commit, release, observe};
}

test('current deployed main needs no intervening classification', async () => {
  const f = fixture();
  const r = await resolveReleaseTarget({cwd:f.cwd, repositoryHead:f.release, fetchImpl:f.observe()});
  assert.equal(r.releaseTargetSha, f.release);
  assert.deepEqual(r.intervening, []);
});
test('documentation commits preserve the independently observed release target', async () => {
  const f = fixture();
  f.commit('docs/one.md', 'one');
  const head = f.commit('docs/two.md', 'two');
  const r = await resolveReleaseTarget({cwd:f.cwd, repositoryHead:head, fetchImpl:f.observe()});
  assert.equal(r.repositoryHeadSha, head);
  assert.equal(r.releaseTargetSha, f.release);
  assert.equal(r.intervening.length, 2);
});
test('production changes block even if a later commit restores the old content', async () => {
  const f = fixture();
  f.commit('app/runtime.js', 'changed');
  f.git('rm', 'app/runtime.js'); f.git('commit', '-qm', 'restore');
  await assert.rejects(resolveReleaseTarget({cwd:f.cwd, repositoryHead:f.git('rev-parse','HEAD'), fetchImpl:f.observe()}), /production-impacting or unknown/);
});
test('foreign or non-first-parent release cannot authorize the current main', async () => {
  const f = fixture();
  f.git('checkout', '-qb', 'other');
  const other = f.commit('docs/other.md','other');
  f.git('checkout','-q','main');
  const head = f.commit('docs/main.md','main');
  await assert.rejects(resolveReleaseTarget({cwd:f.cwd, repositoryHead:head, fetchImpl:f.observe(other)}), /first-parent/);
});
test('disagreeing API witness blocks release proof', async () => {
  const f = fixture();
  const fetchImpl = async (url, options) => new URL(url).hostname === 'api.sekretbip.net'
    ? Response.json({ok:true, releaseSha:'b'.repeat(40)}) : f.observe()(url, options);
  await assert.rejects(resolveReleaseTarget({cwd:f.cwd, repositoryHead:f.release, fetchImpl}), /exact healthy production/);
});
test('unknown or unavailable production read fails closed', async () => {
  const f = fixture();
  await assert.rejects(resolveReleaseTarget({cwd:f.cwd, repositoryHead:f.release, fetchImpl:async () => new Response('',{status:403})}), /probe failed/);
});
test('rejects ambiguous whitespace in changed paths', async () => {
  const f = fixture();
  const head = f.commit('docs/ambiguous.md ', 'x');
  await assert.rejects(resolveReleaseTarget({cwd:f.cwd, repositoryHead:head, fetchImpl:f.observe()}), /ambiguous changed path/);
});
