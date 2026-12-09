import { useState, useRef, useCallback, useEffect } from 'react';
import { RecordingPresets, useAudioRecorder } from 'expo-audio';
import { startBipRecording, stopBipRecording } from '../services/audio/bipRecording';
import { requestMicrophonePermission } from '../components/audio/RecordingPermissionGate';
import { saveRecordingLocally } from '../services/audio/audioStorage';

export type RecordingState =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'paused'
  | 'stopped'
  | 'error';

export interface VoiceRecorderResult {
  state: RecordingState;
  durationMs: number;
  localUri: string | null;
  error: string | null;
  start: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: () => Promise<string | null>;
  discard: () => Promise<void>;
}

export function useVoiceRecorder(): VoiceRecorderResult {
  const [state, setState] = useState<RecordingState>('idle');
  const [durationMs, setDurationMs] = useState(0);
  const [localUri, setLocalUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recordingRef = useRef<typeof recorder | null>(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimer();
      if (recordingRef.current) {
        stopBipRecording(recordingRef.current).catch(() => {});
      }
    };
  }, [clearTimer]);

  const start = useCallback(async () => {
    if (!mountedRef.current || startingRef.current || recordingRef.current) return;
    startingRef.current = true;
    try {
      setState('requesting');
      setError(null);
      setDurationMs(0);
      setLocalUri(null);

      const granted = await requestMicrophonePermission();
      if (!mountedRef.current) return;
      if (!granted) {
        setState('error');
        setError('Microphone permission denied.');
        return;
      }

      if (!(await startBipRecording(recorder, () => mountedRef.current))) return;
      if (!mountedRef.current) {
        await stopBipRecording(recorder).catch(() => null);
        return;
      }
      recordingRef.current = recorder;
      setState('recording');

      timerRef.current = setInterval(() => {
        setDurationMs((d) => d + 100);
      }, 100);
    } catch (e: unknown) {
      if (mountedRef.current) {
        setState('error');
        setError('Recording failed to start.');
      }
    } finally {
      startingRef.current = false;
    }
  }, [recorder]);

  const pause = useCallback(async () => {
    if (!recordingRef.current || state !== 'recording') return;
    try {
      recordingRef.current.pause();
      clearTimer();
      setState('paused');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to pause.');
    }
  }, [state, clearTimer]);

  const resume = useCallback(async () => {
    if (!recordingRef.current || state !== 'paused') return;
    try {
      recordingRef.current.record();
      setState('recording');
      timerRef.current = setInterval(() => {
        setDurationMs((d) => d + 100);
      }, 100);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to resume.');
    }
  }, [state]);

  const stop = useCallback(async (): Promise<string | null> => {
    if (!recordingRef.current) return null;
    try {
      clearTimer();
      const active = recordingRef.current;
      recordingRef.current = null;
      const uri = await stopBipRecording(active);
      setState('stopped');

      if (!uri) {
        setError('No recording URI returned.');
        return null;
      }

      const savedUri = await saveRecordingLocally(uri);
      setLocalUri(savedUri);

      return savedUri;
    } catch (e: unknown) {
      setState('error');
      setError(e instanceof Error ? e.message : 'Failed to stop recording.');
      return null;
    }
  }, [clearTimer]);

  const discard = useCallback(async () => {
    clearTimer();
    if (recordingRef.current) {
      await stopBipRecording(recordingRef.current).catch(() => {});
      recordingRef.current = null;
    }
    setLocalUri(null);
    setDurationMs(0);
    setError(null);
    setState('idle');
  }, [clearTimer]);

  return { state, durationMs, localUri, error, start, pause, resume, stop, discard };
}
