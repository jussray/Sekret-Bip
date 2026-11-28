import React, { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { useAppContext } from '@/context/AppContext';
import { navigateTo } from '@/utils/navigation';
import { loadParentCircleFeed } from '@/utils/sync';
import { ParentCircleScreen } from '@screens/ParentCircleScreen';
import type { ParentCirclePost } from '@/types';

export default function ParentCircleRoute() {
  const {
    parentCirclePosts,
    setParentCirclePosts,
    parentCirclePostText,
    setParentCirclePostText,
    saveParentCirclePost,
    reactToParentPost,
  } = useAppContext();

  const [reportablePostIds, setReportablePostIds] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let active = true;
    setReportablePostIds(new Set());
    void loadParentCircleFeed().then(cloud => {
      if (!active) return;
      const cloudIds = new Set(cloud.map(post => String(post.id)));
      setReportablePostIds(cloudIds);
      if (!cloud.length) return;
      setParentCirclePosts((local: ParentCirclePost[]) => {
        const localOnly = local.filter(post => !cloudIds.has(String(post.id)));
        return [...cloud, ...localOnly];
      });
    }).catch(() => {
      if (active) setReportablePostIds(new Set());
    });
    return () => { active = false; };
  }, [setParentCirclePosts]);

  return (
    <ParentCircleScreen
      parentCirclePosts={parentCirclePosts}
      reportablePostIds={reportablePostIds}
      parentCirclePostText={parentCirclePostText}
      setParentCirclePostText={setParentCirclePostText}
      saveParentCirclePost={saveParentCirclePost}
      reactToParentPost={(id: string | number, type: string) => reactToParentPost(id, type)}
      setScreen={navigateTo}
      BottomNav={null}
      onPostPress={id => router.push(`/(parent)/circle/${id}` as never)}
    />
  );
}
