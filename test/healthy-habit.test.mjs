import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const out = mkdtempSync(join(tmpdir(), 'habit-test-'));
try {
  const require = createRequire(import.meta.url);
  let compiler;
  try { compiler = require.resolve('typescript/bin/tsc'); } catch { compiler = null; }
  const source = fileURLToPath(new URL('../src/features/healthyHabit/habit.ts', import.meta.url));
  const config = join(out, 'tsconfig.json');
  // A dedicated project avoids TypeScript 6 rejecting file arguments when the app tsconfig exists.
  writeFileSync(config, JSON.stringify({
    compilerOptions: { strict: true, target: 'ES2020', module: 'commonjs', rootDir: dirname(source), outDir: out, types: [] },
    files: [source],
  }));
  const args = ['--project', config];
  execFileSync(compiler ? process.execPath : 'tsc', compiler ? [compiler, ...args] : args, { stdio: 'inherit' });
  const { suggestHabit } = createRequire(import.meta.url)(join(out, 'habit.js'));
  const input = { consent: true, source: 'self_report', need: 'rest', anchor: 'before_bed', place: 'quiet_space' };
  test('explicit consent required; no inferred routine', () => {
    assert.equal(suggestHabit(null), null);
    assert.equal(suggestHabit({...input, consent: false}), null);
    assert.equal(suggestHabit({...input, anchor: undefined}), null);
    assert.equal(suggestHabit({...input, source: 'unverified_provider'}), null);
  });
  test('one suggestion, matching actual chosen when and where', () => {
    const result = suggestHabit(input);
    assert.equal(result.when, 'Before getting ready for bed');
    assert.equal(result.where, 'In a quiet space you choose');
    assert.equal(result.id, 'rest');
    assert.equal(result.durationSeconds, 120);
    assert.equal(result.busySeconds, 15);
    assert.ok(result.busySeconds < result.durationSeconds);
  });
  test('every supported combination has a shorter version, with no input echo or medical output', () => {
    for (const need of ['rest','reset','connection']) for (const anchor of ['after_waking','after_school','before_bed']) for (const place of ['quiet_space','desk','shared_space']) {
      const result = suggestHabit({...input,need,anchor,place});
      assert.ok(result && result.busySeconds < result.durationSeconds);
      assert.equal(result.source, 'self_report');
      assert.equal(Object.keys(result).sort().join(','), 'busySeconds,busyVersion,durationSeconds,habit,id,source,when,where');
    }
  });
  test('rejects unknown or prototype-like values and untrusted fields', () => {
    for (const key of ['need','anchor','place']) {
      for (const value of ['__proto__','constructor','unknown',null,123]) assert.equal(suggestHabit({...input,[key]:value}),null);
    }
    const result = suggestHabit({...input, rawHealthRecord:'never echo this', exactLocation:'never echo this'});
    assert.ok(!JSON.stringify(result).includes('never echo this'));
  });
} finally { rmSync(out, {recursive:true,force:true}); }
