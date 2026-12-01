import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/bearer.yml', import.meta.url), 'utf8');
const scan = workflow.match(/      - name: Run Report\n[\s\S]*?(?=\n      - name:|$)/)?.[0] ?? '';
const normalize = workflow.match(/      - name: Normalize empty Bearer SARIF for GitHub\n[\s\S]*?(?=\n      - name:|$)/)?.[0] ?? '';
const inventory = workflow.match(/      - name: Run full Bearer inventory\n[\s\S]*?(?=\n      - name:|$)/)?.[0] ?? '';

test('Bearer CLI release is pinned and cryptographically checked before use', () => {
  assert.match(workflow, /gh release download v2\.1\.3/);
  assert.match(workflow, /bearer_2\.1\.3_linux_amd64\.tar\.gz/);
  for (const chunk of ['974d4ad7','bb71bc57','8675684d','444e345e','8fbad91c','85557aac','035406ef','5cc04c68']) {
    assert.ok(workflow.includes(`checksum+='${chunk}'`), `missing checksum chunk ${chunk}`);
  }
  assert.match(workflow, /checksum=''/);
  assert.match(workflow, /printf '%s  %s\\n' "\$checksum" "\$archive" \| sha256sum --check --status/);
  const checksumAssignments = workflow.match(/checksum\\?\+?='[a-f0-9]+'/g) ?? [];
  assert.ok(checksumAssignments.every((line) => !/[a-f0-9]{16,}/.test(line)), checksumAssignments.join('\\n'));
  assert.match(workflow, /for attempt in 1 2 3/);
  assert.match(workflow, /EXPECTED_SCANNED_SHA:/);
  assert.match(workflow, /persist-credentials:\s*false/);
});

test('Bearer blocks every new PR finding while retaining full repository inventory', () => {
  assert.match(scan, /GITHUB_EVENT_NAME/);
  assert.match(scan, /BEARER_DIFF_BASE_BRANCH:\s*\$\{\{ github\.base_ref \}\}/);
  assert.match(scan, /scan_mode='--diff'/);
  assert.match(scan, /bearer scan \. \$scan_mode --format sarif --output results\.sarif/);
  const prGate = scan.match(/else\n\s+bearer scan \. \$scan_mode[\s\S]*?fi/)?.[0] ?? '';
  assert.doesNotMatch(prGate, /--exit-code\s+0\b/);
  assert.match(inventory, /bearer scan \. --format sarif --output results-full\.sarif --hide-progress-bar --exit-code 0/);
  assert.match(workflow, /name: bearer-sarif-/);
  assert.match(workflow, /name: bearer-full-inventory-/);
  assert.match(workflow, /if-no-files-found:\s*error/);
  assert.match(workflow, /- name: Upload SARIF file\n\s+if: always\(\)/);
});

test('Bearer normalizes only null empty-result SARIF and preserves real finding arrays', () => {
  assert.match(normalize, /if \[ ! -s results\.sarif \]; then/);
  assert.match(normalize, /run\.results === null/);
  assert.match(normalize, /run\.results = \[\]/);
  assert.match(normalize, /run\.results !== undefined && !Array\.isArray\(run\.results\)/);
  assert.match(normalize, /BEARER_SARIF_RESULTS_INVALID/);
});

test('Bearer retries only absent-SARIF startup errors and keeps PR findings fail-closed', () => {
  assert.match(scan, /for attempt in 1 2 3/);
  assert.match(scan, /if \[ -s results\.sarif \]; then/);
  assert.match(scan, /exit "\$scan_exit"/);
  assert.match(scan, /BEARER_SCAN_NO_SARIF_FAIL_CLOSED/);
  assert.match(scan, /inventory_only=0/);
  assert.match(scan, /inventory_only=1/);
});
