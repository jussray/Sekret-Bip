import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const workflow = readFileSync('.github/workflows/mobile-store-readiness.yml', 'utf8');
for (const [job, command] of [
  ['unit-regression', 'npm test'],
  ['sdk-upgrade-rehearsal', 'npm test'],
]) {
  test(job + ' provisions actual media tooling before unit proof', () => {
    const block = workflow.split('\n  ' + job + ':\n')[1]?.split(/\n  [a-z][a-z-]+:\n/)[0];
    assert.ok(block, 'Expected existing job');
    const prerequisite = block.indexOf('name: Require FFmpeg and FFprobe for media tests');
    assert.ok(prerequisite >= 0);
    assert.ok(prerequisite < block.indexOf('run: ' + command));
    assert.match(block, /sudo apt-get install -y --no-install-recommends ffmpeg/);
    assert.match(block, /ffmpeg -version/);
    assert.match(block, /ffprobe -version/);
    assert.doesNotMatch(block, /continue-on-error:\s*true/);
  });
}

test('SDK media prerequisites still execute after a failed Doctor diagnostic', () => {
  const block = workflow.split('\n  sdk-upgrade-rehearsal:\n')[1];
  assert.match(block, /name: Require FFmpeg and FFprobe for media tests\n\s+id: media_tools\n\s+if: \$\{\{ !cancelled\(\) && steps\.resolve\.outcome == 'success' && steps\.sdk57_followup\.outcome == 'success' && steps\.candidate_install\.outcome == 'success' \}\}/);
  assert.match(block, /name: Candidate unit regression\n\s+if: \$\{\{ !cancelled\(\) && steps\.resolve\.outcome == 'success' && steps\.sdk57_followup\.outcome == 'success' && steps\.candidate_install\.outcome == 'success' && steps\.media_tools\.outcome == 'success' \}\}/);
});

test('SDK proof requires a fully resolved and cleanly reinstalled candidate', () => {
  const block = workflow.split('\n  sdk-upgrade-rehearsal:\n')[1];
  const prerequisite = "!cancelled() && steps.resolve.outcome == 'success' && steps.sdk57_followup.outcome == 'success' && steps.candidate_install.outcome == 'success'";
  for (const name of ["Candidate Expo Doctor","Candidate dependency alignment","Candidate store configuration for both variants","Candidate type check","Require FFmpeg and FFprobe for media tests","Candidate unit regression"]) {
    const step = block.split('      - name: ' + name + '\n')[1]?.split('\n      - ')[0];
    assert.ok(step?.includes(prerequisite), name + ' must not run on a partial SDK candidate');
  }
  assert.match(block, /name: Reinstall candidate lockfile\n\s+id: candidate_install/);
});
