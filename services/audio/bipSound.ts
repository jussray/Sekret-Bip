import { createAudioPlayer, type AudioStatus } from 'expo-audio';

export type BipPlaybackStatus = {
  isLoaded: boolean;
  positionMillis: number;
  durationMillis: number;
  didJustFinish: boolean;
  error?: 'AUDIO_PLAYBACK_FAILED';
};

export async function loadBipSound(uri: string) {
  const player = createAudioPlayer({ uri }, { updateInterval: 100 });
  let released = false;
  let listener: ReturnType<typeof player.addListener> | undefined;
  const describe = (status: AudioStatus): BipPlaybackStatus => ({
    isLoaded: status.isLoaded && !status.error,
    positionMillis: Number.isFinite(status.currentTime) ? Math.round(status.currentTime * 1000) : 0,
    durationMillis: Number.isFinite(status.duration) ? Math.round(status.duration * 1000) : 0,
    didJustFinish: status.didJustFinish,
    ...(status.error ? { error: 'AUDIO_PLAYBACK_FAILED' as const } : {}),
  });

  const sound = {
    setOnPlaybackStatusUpdate(callback: ((status: BipPlaybackStatus) => void) | null) {
      listener?.remove();
      listener = undefined;
      if (callback && !released) listener = player.addListener('playbackStatusUpdate', value => callback(describe(value)));
    },
    async unloadAsync() {
      if (released) return;
      released = true;
      try { sound.setOnPlaybackStatusUpdate(null); } finally { player.remove(); }
    },
    async playAsync() {
      player.play();
      return describe(player.currentStatus);
    },
    async pauseAsync() { player.pause(); },
    async setPositionAsync(ms: number) { await player.seekTo(ms / 1000); },
  };

  const waitForLoad = async () => {
    let subscription: ReturnType<typeof player.addListener> | undefined;
    try {
      return await new Promise<BipPlaybackStatus>((resolve, reject) => {
        let settled = false;
        const settle = (value?: BipPlaybackStatus) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          if (value) resolve(value);
          else reject(new Error('AUDIO_LOAD_FAILED'));
        };
        const observe = (value: AudioStatus) => {
          const status = describe(value);
          if (status.error) settle();
          else if (status.isLoaded) settle(status);
        };
        const onLoadTimeout = () => settle();
        const timeout = setTimeout(onLoadTimeout, 12_000);
        try {
          subscription = player.addListener('playbackStatusUpdate', observe);
          if (!settled) observe(player.currentStatus);
        } catch {
          // Reject through the same cleanup path as a playback error or timeout.
          settle();
          return undefined;
        }
      });
    } finally {
      // Release even on early failure. Cleanup cannot strand the load promise.
      subscription?.remove();
    }
  };

  try {
    const status = await waitForLoad();
    return { sound, status };
  } catch {
    await sound.unloadAsync().catch(() => undefined);
    throw new Error('AUDIO_LOAD_FAILED');
  }
}

export type BipSound = Awaited<ReturnType<typeof loadBipSound>>['sound'];
