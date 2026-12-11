import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const name of ['cloud-thoughts-gate.yml', 'comfort-mode-gate.yml']) {
  test(`${name}: mandatory media and database tooling uses only signed Ubuntu sources`, () => {
    const workflow = readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
    const block = workflow.split('- name: Install mandatory real-test tools')[1]?.split('\n      - name:')[0] ?? '';
    assert.ok((s=>{const block=s.split("- name: Install mandatory real-test tools")[1]?.split("\n      - name:")[0]??"";return block.includes('test -r /etc/apt/sources.list.d/ubuntu.sources')&&block.includes('apt_sources=(-o Dir::Etc::sourcelist=/etc/apt/sources.list.d/ubuntu.sources -o Dir::Etc::sourceparts=-)')&&block.includes('sudo apt-get "${apt_sources[@]}" -o APT::Update::Error-Mode=any update -qq')&&block.includes('sudo apt-get "${apt_sources[@]}" install -y -qq postgresql-client ffmpeg')&&block.includes("psql ")&&block.includes("ffmpeg -version")&&block.includes("ffprobe -version")&&block.includes("set -euo pipefail")&&!/allow-unauthenticated|AllowInsecureRepositories|continue-on-error|\|\| true/.test(block)})(workflow), 'required scoped installation and mandatory tool witnesses must remain intact');
    assert.ok(block.includes('guardian_fixture_disposable_sentinel'));
  });
}
