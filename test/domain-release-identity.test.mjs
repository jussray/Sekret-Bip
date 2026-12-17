import assert from 'node:assert/strict';
import test from 'node:test';
import { releaseProbeUrl, verifyReleaseIdentity } from '../domain-e2e/release-identity.mjs';

const expectedSha = 'a'.repeat(40);
const api = {surface:'api-health', origin:'https://api.sekretbip.net', expectedSha};
const web = {surface:'frontend-marker', origin:'https://app.sekretbip.net', expectedSha};
const webMarker = {schemaVersion:2, app:'sekret-bip', surface:'web-front-door',
  environment:'production', branch:'main', canonicalUrl:'https://sekretbip.net', commitSha:expectedSha};

test('API release probe uses the current typed health route, not obsolete /version', () => {
  assert.equal(releaseProbeUrl(api.surface, api.origin), 'https://api.sekretbip.net/health');
  assert.doesNotThrow(() => verifyReleaseIdentity({...api,
    payload:{ok:true,releaseSha:expectedSha,version:{tag:expectedSha}}}));
});
test('rejects a healthy-looking body without the matching baked API release identity', () => {
  for (const payload of [{ok:true,message:expectedSha},{ok:true,releaseSha:'b'.repeat(40),version:{tag:expectedSha}},
    {ok:false,releaseSha:expectedSha,version:{tag:expectedSha}}]) {
    assert.throws(() => verifyReleaseIdentity({...api,payload}), /exact healthy production/);
  }
});
test('requires an independent exact marker on both allowed web fronts', () => {
  for (const origin of ['https://sekretbip.net','https://app.sekretbip.net']) {
    assert.match(releaseProbeUrl(web.surface,origin), /\/\.well-known\/sekret-release\.json$/);
    assert.doesNotThrow(() => verifyReleaseIdentity({...web,origin,payload:webMarker}));
  }
  for (const diff of [{schemaVersion:1},{commitSha:'b'.repeat(40)},{environment:'preview'},{app:'other'},
    {canonicalUrl:'https://other.invalid'},{branch:'review'}]) {
    assert.throws(() => verifyReleaseIdentity({...web,payload:{...webMarker,...diff}}), /exact production/);
  }
});
test('blocks foreign hosts and refuses an omitted or shortened expected commit', () => {
  assert.throws(() => releaseProbeUrl(api.surface,'https://other.invalid'), /not an approved/);
  assert.throws(() => releaseProbeUrl(web.surface,'https://api.sekretbip.net'), /not an approved/);
  for (const value of [undefined,'a'.repeat(8)]) {
    assert.throws(() => verifyReleaseIdentity({...web,expectedSha:value,payload:webMarker}), /Exact current-main/);
  }
});

test('provider version metadata is not the baked release identity', () => {
  for (const version of [undefined, {tag:null}, {tag:'provider-tag-is-metadata'}, {tag:expectedSha}]) {
    assert.doesNotThrow(() => verifyReleaseIdentity({...api,payload:{ok:true,releaseSha:expectedSha,version}}));
  }
  assert.throws(() => verifyReleaseIdentity({...api,payload:{ok:true,version:{tag:expectedSha}}}), /exact healthy production/);
  assert.throws(() => verifyReleaseIdentity({...api,payload:{ok:true,releaseSha:'b'.repeat(40),version:{tag:expectedSha}}}), /exact healthy production/);
});
