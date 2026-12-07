import { loadBipSound } from './bipSound';
import { playLoadedSound } from './oneShotLifecycle.mjs';

/**
 * One-shot helper for simple playback without a hook.
 * For UI with progress tracking, use useAudioPlayer instead.
 */
export async function playOnce(uri: string): Promise<void> {
  // Leave recording/session mode unchanged. Callers already own microphone mode.
  await playLoadedSound(() => loadBipSound(uri));
}

/**
 * Returns the duration in milliseconds of an audio file without playing it.
 */
export async function getAudioDuration(uri: string): Promise<number | null> {
  try {
    const { sound, status } = await loadBipSound(uri);
    const duration = status.isLoaded ? (status.durationMillis ?? null) : null;
    await sound.unloadAsync();
    return duration;
  } catch {
    return null;
  }
}
