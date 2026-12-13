import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const workflow = fs.readFileSync('.github/workflows/playwright.yml', 'utf8');

test('manual Playwright proof defaults to the dispatch SHA and preserves an exact override', () => {
  assert.match(workflow, /target_sha:\n\s+description: Optional exact candidate SHA; blank uses the selected ref at dispatch\n\s+required: false/);
  assert.match(workflow, /EXPECTED_HEAD_SHA: \$\{\{ inputs\.target_sha \|\| github\.sha \}\}/);
  assert.match(workflow, /ref: \$\{\{ env\.EXPECTED_HEAD_SHA \}\}/);
  assert.match(workflow, /test "\$actual" = "\$EXPECTED_HEAD_SHA"/);
});

test('malformed targets fail before checkout without weakening exact identity', () => {
  const start = workflow.indexOf('      - name: Validate exact SHA input before checkout');
  const end = workflow.indexOf('      - name: Check out exact candidate');
  assert.ok(start >= 0 && end > start);
  const step = workflow.slice(start, end).split('        run: |\n')[1];
  assert.ok(step);
  const script = step.trimEnd().split('\n').map((line) => line.replace(/^ {10}/, '')).join('\n');
  const run = (sha) => spawnSync('bash', ['-c', script], {
    env: { PATH: process.env.PATH, EXPECTED_HEAD_SHA: sha },
    encoding: 'utf8',
  });
  assert.equal(run('a'.repeat(40)).status, 0);
  for (const value of ['', 'main', 'a'.repeat(39), 'A'.repeat(40)]) {
    const result = run(value);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /lowercase 40-character commit SHA/);
  }
  assert.doesNotMatch(workflow, /secrets\./);
});

test('browser evidence emits a run-bound provenance receipt without granting authority', () => {
  for (const field of [
    'commitSha: sha',
    'generatedAt: new Date().toISOString()',
    'workflow: clean(process.env.EVIDENCE_WORKFLOW)',
    'id: clean(process.env.EVIDENCE_RUN_ID)',
    'attempt: clean(process.env.EVIDENCE_RUN_ATTEMPT)',
    'node: clean(process.env.EVIDENCE_NODE_VERSION)',
    'playwright: clean(process.env.EVIDENCE_PLAYWRIGHT_VERSION)',
    'merge: false',
    'deploy: false',
    'providerMutation: false',
  ]) {
    assert.ok(workflow.includes(field), `missing provenance field: ${field}`);
  }
  assert.match(workflow, /playwright-provenance-\$\{\{ env\.EXPECTED_HEAD_SHA \}\}-\$\{\{ github\.run_id \}\}/);
});

test('screenshots traces and video remain failure-scoped while provenance is always retained', () => {
  assert.match(workflow, /tracePolicy: 'retain-on-failure'/);
  assert.match(workflow, /screenshotPolicy: 'only-on-failure'/);
  assert.match(workflow, /videoPolicy: 'retain-on-failure'/);
  assert.match(workflow, /- name: Upload browser-evidence provenance\n\s+if: always\(\)/);
  assert.match(workflow, /- name: Upload failure-scoped Playwright evidence\n\s+if: failure\(\)/);
});

test('Playwright workflow uses pinned checkout setup-node and artifact actions', () => {
  assert.match(workflow, /actions\/checkout@11d5960a326750d5838078e36cf38b85af677262/);
  assert.match(workflow, /actions\/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020/);
  assert.match(workflow, /actions\/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02/);
});
