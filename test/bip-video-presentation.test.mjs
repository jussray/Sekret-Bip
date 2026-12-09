import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('journal preview is muted, does not autoplay, and does not cache video', () => {
  const player = read('components/video/BipVideo.tsx');
  assert.match(player, /useVideoPlayer\(\{ uri, useCaching: false \}/);
  assert.match(player, /instance\.muted = preview/);
  assert.match(player, /if \(!preview\) instance\.play\(\)/);
  assert.match(player, /nativeControls=\{!preview\}/);
  assert.match(player, /contentFit=\{preview \? 'cover' : 'contain'\}/);
  assert.match(read('app/(teen)/pages/index.tsx'), /<BipVideo key=\{mediaUri\} uri=\{mediaUri\} style=\{s\.mediaPreview\} presentation="preview"/);
});

test('modal video is source-scoped and only rendered while open', () => {
  const screen = read('screens/VoiceBipScreen.tsx');
  assert.match(screen, /\{playingVideoUri \? \([\s\S]*?<BipVideo\s+key=\{playingVideoUri\}\s+uri=\{playingVideoUri\}\s+style=\{styles\.videoPlayer\}\s+presentation="playback"/);
  assert.match(screen, /onRequestClose=\{\(\) => setPlayingVideoUri\(null\)\}/);
  assert.doesNotMatch(screen, /import \{[^}]*\bVideo\b[^}]*\} from 'expo-av'/);
});
