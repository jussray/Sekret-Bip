// Keep native resource ownership independent of the playback provider.
export async function playLoadedSound(createSound) {
  const { sound, status } = await createSound();
  let released = false;
  async function release() {
    if (released) return;
    released = true;
    try {
      sound.setOnPlaybackStatusUpdate(null);
    } catch {
      console.warn('AUDIO_ONE_SHOT_LISTENER_RELEASE_FAILED');
    }
    try {
      await sound.unloadAsync();
    } catch {
      console.warn('AUDIO_ONE_SHOT_RESOURCE_RELEASE_FAILED');
    }
  }
  try {
    if (!status?.isLoaded) throw new Error('AUDIO_LOAD_FAILED');
    sound.setOnPlaybackStatusUpdate(next => {
      if ((next.isLoaded && next.didJustFinish) || (!next.isLoaded && next.error)) {
        void release();
      }
    });
    const started = await sound.playAsync();
    if (!started?.isLoaded) throw new Error('AUDIO_PLAY_FAILED');
  } catch (error) {
    await release();
    throw error;
  }
}
