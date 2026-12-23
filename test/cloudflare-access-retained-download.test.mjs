import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

test('retained Bip evidence downloads the producer ID through the same-run artifact service', () => {
  const workflow = readFileSync(new URL('../.github/workflows/audit-cloudflare-zone-access-coverage.yml', import.meta.url), 'utf8');
  const download = workflow.split('      - name: Download retained provider evidence\n')[1]?.split('\n      - name:')[0];
  assert.ok(download);
  assert.ok(download.includes('artifact-ids: ${{ needs.provider_audit.outputs.evidence_artifact_id }}'));
  assert.doesNotMatch(download, /github-token:|repository:|run-id:/);
  assert.ok(workflow.includes('Fail closed after retaining provider evidence'));
  assert.ok(workflow.includes("steps.receipt_guard.outcome == 'success'"));
});
