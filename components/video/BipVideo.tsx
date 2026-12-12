import React, { type ComponentProps } from 'react';
import { useVideoPlayer, VideoView } from 'expo-video';

type Props = {
  uri: string;
  style: ComponentProps<typeof VideoView>['style'];
  presentation: 'preview' | 'playback';
};

/** A source-scoped player; unmounting a preview or modal releases its player. */
export function BipVideo({ uri, style, presentation }: Props) {
  const preview = presentation === 'preview';
  const player = useVideoPlayer({ uri, useCaching: false }, instance => {
    instance.muted = preview;
    if (!preview) instance.play();
  });

  return (
    <VideoView
      player={player}
      style={style}
      contentFit={preview ? 'cover' : 'contain'}
      nativeControls={!preview}
    />
  );
}
