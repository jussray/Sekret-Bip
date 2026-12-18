import { setAudioModeAsync, type AudioRecorder } from 'expo-audio';

export async function startBipRecording(recorder: AudioRecorder, isActive: () => boolean): Promise<boolean> {
  await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: false });
  try {
    await recorder.prepareToRecordAsync();
    if (!isActive()) {
      await stopBipRecording(recorder).catch(() => null);
      return false;
    }
    recorder.record();
    return true;
  } catch {
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    throw new Error('AUDIO_RECORD_START_FAILED');
  }
}

export async function stopBipRecording(recorder: AudioRecorder): Promise<string | null> {
  try {
    await recorder.stop();
    return recorder.uri;
  } finally {
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
  }
}
