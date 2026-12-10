import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const workflow of ['comfort-mode-gate.yml', 'cloud-thoughts-gate.yml', 'onboarding-type-gate.yml']) {
  test(`${workflow} provisions real media tools before the complete unit suite`, () => {
    const source = readFileSync(new URL('../.github/workflows/' + workflow, import.meta.url), 'utf8');
    const install = source.indexOf('      - name: Install video proof tooling for complete unit suite');
    const unit = source.indexOf('      - name: Run complete unit suite');
    assert.ok(install >= 0 && install < unit);
    const step = source.slice(install, unit);
    assert.match(step, /sudo apt-get install -y ffmpeg/);
    assert.match(step, /ffmpeg -version/);
    assert.match(step, /ffprobe -version/);
    assert.match(source.slice(unit), /npm test/);
  });
}
