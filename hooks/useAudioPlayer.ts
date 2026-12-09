import { useState, useRef, useCallback, useEffect } from 'react';
import { loadBipSound, type BipSound, type BipPlaybackStatus } from '../services/audio/bipSound';

export type PlaybackState = 'idle' | 'loading' | 'playing' | 'paused' | 'finished' | 'error';

export interface AudioPlayerResult {
  state: PlaybackState;
  positionMs: number;
  durationMs: number;
  progress: number;
  error: string | null;
  load: (uri: string) => Promise<void>;
  play: () => Promise<void>;
  pause: () => Promise<void>;
  seek: (ms: number) => Promise<void>;
  unload: () => Promise<void>;
}

export function useAudioPlayer(): AudioPlayerResult {
  const [state, setState] = useState<PlaybackState>('idle');
  const [positionMs, setPositionMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const soundRef = useRef<BipSound | null>(null);
  const loadAttemptRef = useRef(0);

  const releaseCurrent = useCallback(async () => {
    const current = soundRef.current;
    soundRef.current = null;
    if (current) await current.unloadAsync().catch(() => {});
  }, []);

  const unload = useCallback(async () => {
    const attempt = ++loadAttemptRef.current;
    await releaseCurrent();
    if (attempt !== loadAttemptRef.current) return;
    setState('idle');
    setPositionMs(0);
    setDurationMs(0);
    setError(null);
  }, [releaseCurrent]);

  useEffect(() => {
    return () => {
      loadAttemptRef.current++;
      void releaseCurrent();
    };
  }, [releaseCurrent]);

  const load = useCallback(async (uri: string) => {
    const attempt = ++loadAttemptRef.current;
    await releaseCurrent();
    if (attempt !== loadAttemptRef.current) return;
    try {
      setState('loading');
      setError(null);

      const onPlaybackStatus = (s: BipPlaybackStatus) => {
        if (attempt !== loadAttemptRef.current) return;
        if (s.error) {
          void releaseCurrent();
          setState('error');
          setError('Playback failed.');
          return;
        }
        if (!s.isLoaded) return;
        setPositionMs(s.positionMillis);
        setDurationMs(s.durationMillis ?? 0);
        if (s.didJustFinish) setState('finished');
      };

      const { sound, status } = await loadBipSound(uri);
      if (attempt !== loadAttemptRef.current) {
        await sound.unloadAsync().catch(() => {});
        return;
      }
      soundRef.current = sound;
      sound.setOnPlaybackStatusUpdate(onPlaybackStatus);
      if (status.isLoaded) {
        setDurationMs(status.durationMillis ?? 0);
      }
      setState('paused');
    } catch {
      if (attempt !== loadAttemptRef.current) return;
      void releaseCurrent();
      setState('error');
      setError('Failed to load audio.');
    }
  }, [releaseCurrent]);

  const play = useCallback(async () => {
    if (!soundRef.current) return;
    try {
      await soundRef.current.playAsync();
      setState('playing');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Playback failed.');
    }
  }, []);

  const pause = useCallback(async () => {
    if (!soundRef.current) return;
    try {
      await soundRef.current.pauseAsync();
      setState('paused');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Pause failed.');
    }
  }, []);

  const seek = useCallback(async (ms: number) => {
    if (!soundRef.current) return;
    try {
      await soundRef.current.setPositionAsync(ms);
      setPositionMs(ms);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Seek failed.');
    }
  }, []);

  const progress = durationMs > 0 ? positionMs / durationMs : 0;

  return { state, positionMs, durationMs, progress, error, load, play, pause, seek, unload };
}
