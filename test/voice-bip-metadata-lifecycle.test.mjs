import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const root = process.cwd();
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

// Regression guard for issue #667: VoiceBipScreen already called the canonical
// fetchSekretVoice() route, but dropped the provider/model/timing metadata it
// returns and never unloaded the player it created for playback.

test('VoiceBipScreen stores voice provider/timing metadata separately from the audio URI', () => {
  const source = read('screens/VoiceBipScreen.tsx');

  assert.match(source, /const \[replyVoiceMeta,\s*setReplyVoiceMeta\]\s*=\s*useState/);
  assert.match(source, /const audio = await fetchSekretVoice\(/);
  assert.match(source, /const \{ audioBase64, contentType, characterId, \.\.\.meta \} = audio/);
  assert.match(source, /setReplyVoiceMeta\(meta\)/);

  // Reset points: a stale reply's metadata must not leak into the next one.
  assert.match(source, /setReplyAudioUri\(''\);\s*\n\s*setReplyVoiceMeta\(null\);/);
});

test('VoiceBipScreen never logs voice metadata, timing or otherwise', () => {
  const source = read('screens/VoiceBipScreen.tsx');

  // timing.characters carries the literal spoken reply text once a caller
  // requests includeTiming (AGENTS.md: no private user content in logs).
  // A Bearer + Codex review finding both flagged a __DEV__ console.log of
  // this metadata (even after reducing it to non-content fields, Bearer kept
  // flagging the call site) — removed entirely rather than re-redacted again,
  // since logging it was never required by #667, only storing it in state.
  assert.doesNotMatch(source, /console\.log\('\[VoiceBipScreen\] voice metadata'/);
});

test('VoiceBipScreen unloads the reply player instead of leaking playback instances', () => {
  const source = read('screens/VoiceBipScreen.tsx');

  assert.match(source, /const replySoundRef\s*=\s*useRef<BipSound \| null>\(null\)/);

  // playReplyAudio unloads any prior sound before creating a new one.
  assert.match(
    source,
    /const playReplyAudio = async \(\) => \{[\s\S]*?prior\.unloadAsync\(\)[\s\S]*?loadBipSound/,
  );
  // ...and unloads itself once playback finishes.
  assert.match(source, /didJustFinish[\s\S]*?sound\.unloadAsync\(\)/);

  // Two overlapping taps can both pass the "no prior sound" check before
  // either finishes loading the player (decoding a data URI is asynchronous).
  // Whichever call's player loses the race for the ref must unload itself
  // instead of leaking.
  assert.match(
    source,
    /const \{ sound \} = created;\s*\n\s*if \(attempt !== replyPlaybackAttemptRef\.current \|\| replySoundRef\.current\) \{[\s\S]*?sound\.unloadAsync\(\)[\s\S]*?return;\s*\n\s*\}/,
  );

  // Unmount cleanup also unloads any sound left playing.
  assert.match(
    source,
    /if \(recordingRef\.current\) void stopBipRecording\(recordingRef\.current\)\.catch\(\(\) => null\);\s*\n\s*replySoundRef\.current\?\.unloadAsync\(\)\.catch\(\(\) => null\);/,
  );

  // A newer tap's teardown can unload this exact sound while its own
  // playAsync() is still in flight, rejecting that promise. Nothing catches
  // the awaited call in the async press handler, so an uncaught rejection
  // must not be possible here.
  assert.match(source, /await sound\.playAsync\(\)\.catch\(\(\) => null\);/);
});

test('the canonical voice contract already carries provider, model, and timing metadata (residual-zero check)', () => {
  const contract = read('src/contracts/sekretApi.ts');
  const api = read('src/utils/api.ts');

  assert.match(contract, /requiresPreciseLipSync\?:\s*boolean/);
  assert.match(contract, /includeTiming\?:\s*boolean/);
  assert.match(contract, /timing\?:\s*CharacterAlignment/);

  assert.match(api, /voiceProvider: result\.data\.voiceProvider/);
  assert.match(api, /timing: result\.data\.timing/);
});

function playbackHarness(loadBipSound) {
  const source = read('screens/VoiceBipScreen.tsx');
  const handler = source.match(/  const playReplyAudio = async \(\) => \{[\s\S]*?\n  \};/);
  assert.ok(handler, 'real screen playback handler must exist');
  const ref = { current: null };
  const attempt = { current: 0 };
  const state = { failed: false, pulses: 0 };
  // Execute the actual handler with only the Expo platform audio API replaced.
  const play = vm.runInNewContext(handler[0] + '\nplayReplyAudio;', {
    loadBipSound,
    replyAudioUri: 'synthetic-audio',
    replySoundRef: ref,
    replyPlaybackAttemptRef: attempt,
    setReplyPlaybackFailed: (value) => { state.failed = value; },
    clearTalkPulses: () => { state.pulses = 0; },
    scheduleTalkPulses: (timing) => { state.pulses += 1; state.timing = timing; },
    replyVoiceMeta: { timing: { characterStartTimesSeconds: [0, 0.2] } },
  });
  return { play, ref, attempt, state };
}

function syntheticSound({ rejectPlay = false } = {}) {
  let listener;
  const sound = {
    unloaded: 0,
    async unloadAsync() { sound.unloaded += 1; },
    setOnPlaybackStatusUpdate(callback) { listener = callback; },
    async playAsync() {
      if (rejectPlay) throw new Error('synthetic play failure');
      return { isLoaded: true };
    },
    finish() { listener({ isLoaded: true, didJustFinish: true }); },
  };
  return sound;
}

test('decode failure preserves the written reply and allows a successful retry', async () => {
  let calls = 0;
  const sound = syntheticSound();
  const h = playbackHarness(async () => {
    if (++calls === 1) throw new Error('synthetic decode failure');
    return { sound };
  });
  await h.play();
  assert.equal(h.state.failed, true);
  assert.equal(h.ref.current, null);
  await h.play();
  assert.equal(h.state.failed, false);
  assert.equal(h.ref.current, sound);
  sound.finish();
  assert.equal(h.ref.current, null);
  assert.equal(sound.unloaded, 1);
  assert.equal(h.state.pulses, 0);
});

test('failed playback unloads the instance and resets the speaking animation', async () => {
  const sound = syntheticSound({ rejectPlay: true });
  const h = playbackHarness(async () => ({ sound }));
  await h.play();
  assert.equal(h.state.failed, true);
  assert.equal(h.ref.current, null);
  assert.equal(sound.unloaded, 1);
  assert.equal(h.state.pulses, 0);
});

test('a delayed older decode cannot replace the latest sound or survive invalidation', { timeout: 3000 }, async () => {
  const oldSound = syntheticSound();
  const newSound = syntheticSound();
  let resolveOld;
  let calls = 0;
  const h = playbackHarness(() => ++calls === 1
    ? new Promise(resolve => { resolveOld = resolve; })
    : Promise.resolve({ sound: newSound }));
  const old = h.play();
  await h.play();
  resolveOld({ sound: oldSound });
  await old;
  assert.equal(h.ref.current, newSound);
  assert.equal(oldSound.unloaded, 1);
  assert.equal(h.state.failed, false);

  let resolvePending;
  const pendingSound = syntheticSound();
  const pending = playbackHarness(() => new Promise(resolve => { resolvePending = resolve; }));
  const play = pending.play();
  pending.attempt.current += 1;
  resolvePending({ sound: pendingSound });
  await play;
  assert.equal(pending.ref.current, null);
  assert.equal(pendingSound.unloaded, 1);
});


test('talk pulses wait for loaded playback and cannot be scheduled by a superseded sound', { timeout: 3000 }, async () => {
  let finishOld;
  let startedOld;
  const started = new Promise(resolve => { startedOld = resolve; });
  const oldSound = syntheticSound();
  oldSound.playAsync = () => { startedOld(); return new Promise(resolve => { finishOld = resolve; }); };
  const newSound = syntheticSound();
  let calls = 0;
  const h = playbackHarness(async () => ({ sound: ++calls === 1 ? oldSound : newSound }));
  const old = h.play();
  await Promise.race([started, old.then(() => { throw new Error('older playback never reached the synthetic player'); })]);
  assert.equal(h.state.pulses, 0);
  await h.play();
  assert.equal(h.ref.current, newSound);
  assert.equal(h.state.pulses, 1);
  assert.deepEqual(h.state.timing.characterStartTimesSeconds, [0, 0.2]);
  finishOld({ isLoaded: true });
  await old;
  assert.equal(h.ref.current, newSound);
  assert.equal(h.state.pulses, 1);
  assert.equal(oldSound.unloaded, 1);
  newSound.finish();
  assert.equal(h.state.pulses, 0);
});

test('Video Bip converts Expo camera milliseconds into the saved minutes and seconds', () => {
  const handler = read('screens/VoiceBipScreen.tsx').match(/  const startVideoRecording = async \(\) => \{[\s\S]*?\n  \};/)?.[0];
  assert.ok(handler, 'real camera handler must exist');
  const seconds = handler.match(/^\s*const secs = ([^;]*);/m)?.[1];
  const label = handler.match(/^\s*duration: (.*),$/m)?.[1];
  assert.ok(seconds && label, 'camera duration conversion must be used by the saved note');

  for (const [duration, expected] of [
    [12345, '0:12'], [59999, '0:59'], [60000, '1:00'],
    [999, '0:00'], [null, '0:00'], [undefined, '0:00'], [-1, '0:00'], [NaN, '0:00'], [Infinity, '0:00'],
  ]) {
    const actual = vm.runInNewContext('const secs = ' + seconds + '; ' + label + ';', { asset: { duration } });
    assert.equal(actual, expected, 'camera duration ' + String(duration));
  }
});
