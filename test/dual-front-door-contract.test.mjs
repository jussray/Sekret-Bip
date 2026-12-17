import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const welcome = readFileSync('screens/WebWelcomeScreen.tsx', 'utf8');
const theme = readFileSync('constants/frontDoorTheme.ts', 'utf8');
const index = readFileSync('app/index.tsx', 'utf8');

test('front door presents one audience world at a time', () => {
  assert.match(welcome, /type WelcomeAudience = 'teen' \| 'bip-jr'/);
  assert.match(welcome, /web-welcome-hero-teen/);
  assert.match(welcome, /web-welcome-hero-bip-jr/);
  assert.match(welcome, /web-welcome-audience-switch/);
  assert.match(welcome, /setActiveAudience\(copy\.nextAudience\)/);
  assert.doesNotMatch(welcome, /I'm Teen/);
  assert.doesNotMatch(welcome, /I’m a Parent \/ Guardian/);
});

test('public Teen front door uses approved full Family poster with real companion introductions', () => {
  assert.match(welcome, /CANON_FAMILY_POSTER_IMAGE/);
  assert.match(welcome, /<CanonCompanionShowcase/);
  assert.match(welcome, /Approved unified Se’kret Bip family artwork/);
  assert.doesNotMatch(welcome, /TEEN_HERO = require/);
});

test('teen and Bip Jr keep truthful audience-specific action copy', () => {
  assert.match(welcome, /YOUR PEOPLE\. YOUR PEACE\./);
  assert.match(welcome, /YOUR FAMILY\. YOUR SPACE\./);
  assert.match(welcome, /Enter Se’kret Bip/);
  assert.match(welcome, /Enter with a grown-up/);
  assert.match(welcome, /Bip Jr family welcome — continue to family setup/);
});

test('audience maps to existing account-side authority instead of adding another identity model', () => {
  assert.match(welcome, /return side === 'parent' \? 'bip-jr' : 'teen'/);
  assert.match(welcome, /return audience === 'bip-jr' \? 'parent' : 'teen'/);
  assert.match(index, /<WebWelcomeScreen/);
  assert.match(index, /setSelectedEntrySide\(side\)/);
  assert.match(index, /setUserSide\(side\)/);
});

test('front-door theme keeps shared Bip atmosphere and safe-area contracts', () => {
  assert.match(theme, /heroSafeArea/);
  assert.match(theme, /teen:/);
  assert.match(theme, /bipJr:/);
  assert.match(theme, /ambientViolet/);
  assert.match(theme, /ambientPink/);
  assert.match(theme, /heroGlow/);
});

test('public teen first paint matches the preserved welcome composition copy', () => {
  assert.match(welcome, /eyebrow: 'YOUR PEOPLE\. YOUR PEACE\.'/);
  assert.match(welcome, /title: 'Come on in\.'/);
  assert.match(welcome, /A safe little world where teens and parents can stay close/);
  assert.doesNotMatch(welcome, /eyebrow: 'PUBLIC PREVIEW'/);
  assert.match(index, /const publicWelcomeSide: AccountSide = previewSide \?\? buildSide \?\? 'teen';/);
});

test('parent side has a dedicated public link to the independent parent deployment', () => {
  const link = welcome.match(/<Pressable\s+testID="web-welcome-parent-side"[\s\S]*?<\/Pressable>/)?.[0];
  assert.ok(link, 'dedicated parent entry is missing');
  assert.match(link, /accessibilityRole="link"/);
  assert.match(link, /Linking\.openURL\('https:\/\/parents\.sekretbip\.net\/'\)/);
  assert.doesNotMatch(link, /router\.push|onEnter\(|setActiveAudience/);
});
