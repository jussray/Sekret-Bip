import assert from 'node:assert/strict';
import test from 'node:test';
import { playLoadedSound } from '../services/audio/oneShotLifecycle.mjs';

function fixture({ initial = { isLoaded: true }, playError, playStatus = { isLoaded: true }, immediateFinish = false } = {}) {
  let listener = null;
  let unloaded = 0;
  let starts = 0;
  const sound = {
    setOnPlaybackStatusUpdate(next) { listener = next; },
    async playAsync() {
      starts++;
      if (playError) throw playError;
      if (immediateFinish) listener?.({ isLoaded: true, didJustFinish: true });
      return playStatus;
    },
    async unloadAsync() { unloaded++; },
  };
  return {
    create: async () => ({ sound, status: initial }),
    emit: status => listener?.(status),
    get listener() { return listener; },
    get unloaded() { return unloaded; },
    get starts() { return starts; },
  };
}

test('completed playback releases the sound and listener exactly once', async () => {
  const f = fixture();
  await playLoadedSound(f.create);
  const late = f.listener;
  assert.equal(f.unloaded, 0);
  f.emit({ isLoaded: true, didJustFinish: true });
  late?.({ isLoaded: true, didJustFinish: true });
  assert.equal(f.unloaded, 1);
  assert.equal(f.listener, null);
});

test('listener is registered before even immediate playback completion', async () => {
  const f = fixture({ immediateFinish: true });
  await playLoadedSound(f.create);
  assert.equal(f.unloaded, 1);
});

test('playback rejection releases the allocated sound', async () => {
  const f = fixture({ playError: new Error('fixture decode failure') });
  await assert.rejects(playLoadedSound(f.create));
  assert.equal(f.unloaded, 1);
  assert.equal(f.listener, null);
});

test('native terminal error releases the sound', async () => {
  const f = fixture();
  await playLoadedSound(f.create);
  f.emit({ isLoaded: false, error: 'fixture native error' });
  assert.equal(f.unloaded, 1);
});

test('unloaded initial status fails without starting playback', async () => {
  const f = fixture({ initial: { isLoaded: false } });
  await assert.rejects(playLoadedSound(f.create));
  assert.equal(f.starts, 0);
  assert.equal(f.unloaded, 1);
});

test('unloaded start status fails and releases the sound', async () => {
  const f = fixture({ playStatus: { isLoaded: false } });
  await assert.rejects(playLoadedSound(f.create));
  assert.equal(f.unloaded, 1);
});

test('reports both cleanup failures without replacing a playback error or exposing native messages', async (t) => {
  const diagnostics = t.mock.method(console, 'warn', () => {});
  const playbackError = new Error('playback unavailable');
  let unloads = 0;
  await assert.rejects(playLoadedSound(async () => ({
    status: { isLoaded: true },
    sound: {
      setOnPlaybackStatusUpdate(next) {
        if (next === null) throw new Error('private listener details');
      },
      async playAsync() { throw playbackError; },
      async unloadAsync() { unloads++; throw new Error('private sound details'); },
    },
  })), error => error === playbackError);
  assert.equal(unloads, 1);
  assert.deepEqual(diagnostics.mock.calls.map(call => call.arguments), [
    ['AUDIO_ONE_SHOT_LISTENER_RELEASE_FAILED'],
    ['AUDIO_ONE_SHOT_RESOURCE_RELEASE_FAILED'],
  ]);
});
