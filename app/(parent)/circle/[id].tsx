import React from 'react';
import { Redirect } from 'expo-router';

// Legacy links cannot load an authorized post through the old local cache.
// Keep all Parent Circle reads and actions in the verified guardian feed.
export default function ParentCirclePostDetail() {
  return <Redirect href="/(parent)/circle/feed" />;
}
