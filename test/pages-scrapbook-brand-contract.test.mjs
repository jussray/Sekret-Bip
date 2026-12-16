import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const home = read('app/(teen)/pages/index.tsx');
const chooser = read('app/(teen)/pages/new.tsx');
const history = read('app/(teen)/pages/history.tsx');
const detail = read('app/(teen)/pages/[id].tsx');
const voice = read('screens/VoiceBipScreen.tsx');
const atmosphere = read('components/pages/ScrapbookBackdrop.tsx');

test('one accessible scrapbook atmosphere brands Pages chooser, history, detail and Voice Bip', () => {
  for (const [name, source] of [['chooser', chooser], ['history', history], ['detail', detail], ['voice', voice]]) {
    assert.match(source, /<ScrapbookBackdrop\s*\/>/, name);
    assert.match(source, /SCRAPBOOK_PAGES_THEME/, name);
  }
  assert.match(atmosphere, /pointerEvents="none"/);
  assert.match(atmosphere, /accessibilityElementsHidden/);
  assert.match(atmosphere, /bg-raylene-room-night\.png/);
});

test('composer, camera/media handoff and real voice route are preserved', () => {
  assert.match(chooser, /params: \{ compose: '1' \}/);
  assert.match(chooser, /preloadImageUri/);
  assert.match(chooser, /preloadVideoUri/);
  assert.match(home, /setMediaType\(videoUri \? 'video' : 'photo'\)/);
  assert.match(home, /composerRef\.current\?\.focus\(\)/);
  assert.match(home, /TEEN_ROUTES\.voiceBip/);
  assert.match(voice, /startBipRecording/);
  assert.match(voice, /stopBipRecording/);
  assert.match(voice, /requestRecordingPermissionsAsync/);
});

test('five canonical teen companions remain, with Suhana alone using the approved portrait', () => {
  assert.match(home, /if \(character === 'suhana'\) return PAGES_SUHANA_PORTRAIT/);
  for (const name of ['Suhana', 'Sy', 'Cloud', 'Night', 'Ja']) assert.match(home, new RegExp("name: '" + name + "'"));
  assert.doesNotMatch(home, /BipJrCrew|Bip Jr\./);
});

test('journal privacy and parent Bridge consent have not been removed', () => {
  for (const needed of ['checkTextBeforePost', 'SafetyExperienceSheet', 'createBridgeShareRequest', 'revokeBridgeShareRequest','patchJournalEntry','locked', 'sendCompanionMessage']) {
    assert.ok(home.includes(needed), needed);
  }
  assert.match(detail, /patchJournalEntry/);
  assert.match(history, /COMPANION_FILTERS/);
  assert.match(home, /\['shared', 'Shared'\]/);
  assert.match(home, /pages-library-filter-\$\{key\}/);
});
