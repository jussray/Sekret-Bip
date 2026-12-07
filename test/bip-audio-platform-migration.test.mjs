import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

function load(path, expo) {
  const source = ts.transpile(read(path), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
  const exports = {};
  runInNewContext(source, { exports, require(name) {
    assert.equal(name, 'expo-audio');
    return expo;
  }, setTimeout, clearTimeout });
  return exports;
}

test('playback loads, retains milliseconds, and releases native player once', async () => {
  let releases = 0, callbacks = 0, removed = 0, position;
  const player = {
    currentStatus: { isLoaded: true, currentTime: 1.3, duration: 2.5, didJustFinish: false },
    addListener() { callbacks++; return { remove() { removed++; } }; },
    play() {},
    remove() { releases++; },
    async seekTo(seconds) { position = seconds; },
  };
  const { loadBipSound } = load('services/audio/bipSound.ts', { createAudioPlayer: () => player });
  const { sound, status } = await loadBipSound('fixture://audio');
  assert.equal(status.positionMillis, 1300);
  assert.equal(status.durationMillis, 2500);
  sound.setOnPlaybackStatusUpdate(() => {});
  assert.equal((await sound.playAsync()).isLoaded, true);
  await sound.setPositionAsync(400);
  assert.equal(position, 0.4);
  await sound.unloadAsync();
  await sound.unloadAsync();
  assert.equal(releases, 1);
  assert.equal(removed, callbacks);
});

test('failed playback releases resources and hides provider detail', async () => {
  let released = false;
  const { loadBipSound } = load('services/audio/bipSound.ts', { createAudioPlayer: () => ({
    currentStatus: { isLoaded: false, error: 'fixture private URI' },
    addListener: () => ({ remove() {} }),
    remove() { released = true; },
  }) });
  await assert.rejects(loadBipSound('fixture://audio'), /^Error: AUDIO_LOAD_FAILED$/);
  assert.equal(released, true);
});

test('throwing load-listener cleanup still settles and releases the player', { timeout: 1000 }, async () => {
  for (const emitsDuringSubscription of [false, true]) {
    let releases = 0;
    const loaded = { isLoaded: true, currentTime: 0, duration: 2, didJustFinish: false };
    const { loadBipSound } = load('services/audio/bipSound.ts', { createAudioPlayer: () => ({
      currentStatus: loaded,
      addListener(_event, observe) {
        if (emitsDuringSubscription) observe(loaded);
        return { remove() { throw new Error('private native error'); } };
      },
      remove() { releases++; },
    }) });
    await assert.rejects(loadBipSound('fixture://audio'), /^Error: AUDIO_LOAD_FAILED$/);
    assert.equal(releases, 1);
  }
});

test('recording keeps background disabled and resets audio mode after stop failure', async () => {
  const modes = [];
  const { startBipRecording, stopBipRecording } = load('services/audio/bipRecording.ts', { setAudioModeAsync: async mode => { modes.push(mode); } });
  const recorder = { async prepareToRecordAsync() {}, record() {}, async stop() { throw Error('stop failed'); } };
  assert.equal(await startBipRecording(recorder, () => true), true);
  assert.equal(modes[0].allowsBackgroundRecording, false);
  await assert.rejects(stopBipRecording(recorder), /stop failed/);
  assert.equal(modes[1].allowsRecording, false);
  await assert.rejects(startBipRecording({ async prepareToRecordAsync() { throw Error('private provider output'); } }, () => true), /^Error: AUDIO_RECORD_START_FAILED$/);
  assert.equal(modes.at(-1).allowsRecording, false);
});

test('leaving the screen during recorder preparation never starts capture', async () => {
  const modes = [];
  const { startBipRecording } = load('services/audio/bipRecording.ts', { setAudioModeAsync: async mode => { modes.push(mode); } });
  const recorder = { async prepareToRecordAsync() {}, record() { assert.fail('recording started after cancellation'); }, async stop() {} };
  assert.equal(await startBipRecording(recorder, () => false), false);
  assert.equal(modes.at(-1).allowsRecording, false);
});

test('recording startup failures and denied permission show safe feedback without beginning capture', async () => {
  const screen = read('screens/VoiceBipScreen.tsx');
  const source = screen.slice(screen.indexOf('  const startRecording = async () => {'), screen.indexOf('  const stopRecording = async () => {'));
  for (const [granted, failure, expected] of [
    [true, true, 'Could not start recording. Please try again.'],
    [false, false, 'Microphone permission is needed to record.'],
  ]) {
    const errors = [], active = [];
    const startingRef = {current: false};
    const start = runInNewContext(source + '\nstartRecording;', {
      mountedRef: {current: true}, startingRef, recordingRef: {current: null},
      setIsRecordingStarting() {}, setRecordingStartError(value) { errors.push(value); },
      requestRecordingPermissionsAsync: async () => ({granted}),
      startBipRecording: async () => { if (failure) throw Error('private provider output'); return false; },
      recorder: {}, setIsRecording(value) { active.push(value); },
    });
    await start();
    assert.equal(errors.at(-1), expected);
    assert.equal(active.length, 0);
    assert.equal(startingRef.current, false);
  }
});
