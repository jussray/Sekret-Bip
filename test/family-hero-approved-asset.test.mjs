import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';

test('the exact approved family art is bundled, not remotely substituted', () => {
  const file = new URL('../assets/images/family-hero-approved-20261203.jpg', import.meta.url);
  const bytes = fs.readFileSync(file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), 'd6f1f653f2a3fc19c7ba1c2cc3ede867d09ffc634c4785fa26f51bbc23f454e7');
});
test('public native and web welcome share the entry callback and keep account gates', () => {
  const entry = fs.readFileSync(new URL('../app/index.tsx', import.meta.url), 'utf8');
  assert.match(entry, /nativePublicWelcome/);
  assert.match(entry, /canOfferSignIn/);
  assert.match(entry, /setSelectedEntrySide\(side\)/);
  assert.match(entry, /setUserSide\(side\)/);
  assert.match(entry, /setSplashEntered\(true\)/);
  assert.match(entry, /<SplashScreen/);
  assert.match(entry, /if \(Platform\.OS === 'web' && !splashEntered && !hasSignedInWebSession\)/);
  const nativeGate = entry.match(/const nativePublicWelcome = ([\s\S]*?);/)?.[1] ?? '';
  for (const marker of ["Platform.OS !== 'web'", "publicWelcomeSide === 'teen'", 'isAuthResolved', '!session?.user', 'canOfferSignIn', '!splashEntered']) {
    assert.ok(nativeGate.includes(marker), 'native public welcome must preserve ' + marker);
  }
  assert.match(entry, /allowAudienceSwitch=\{Platform\.OS === 'web'\}/);
  const hero = fs.readFileSync(new URL('../components/companions/CanonCompanionShowcase.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(hero, /StyleSheet\.absoluteFillObject/);
});
