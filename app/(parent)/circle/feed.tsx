import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { navigateTo } from '@/utils/navigation';
import { useVerificationContext } from '@/context/VerificationContext';
import { isGuardianVerified } from '@/services/verificationState';
import {
  loadParentCommunityFeed,
  createParentCommunityPost,
  reactToParentCommunityPost,
  replyToParentCommunityPost,
  reportParentCommunityPost,
  type ParentCommunityPost,
  type ParentCommunityErrorCode,
} from '@/utils/sync';
import { ParentCircleScreen } from '@screens/ParentCircleScreen';
import type { ParentCirclePost } from '@/types';

function communityToLocal(posts: ParentCommunityPost[]): ParentCirclePost[] {
  return posts.map(post => ({
    id: post.id,
    text: post.text,
    date: new Date(post.createdAt).toLocaleDateString(),
    time: new Date(post.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
    circleTag: post.circleTag,
    reactions: post.reactions,
    quietRepliesCount: post.quietRepliesCount,
  }));
}

const ERROR_COPY: Record<ParentCommunityErrorCode, string> = {
  authentication_required: 'Please sign in again to use Parent Circle.',
  permanent_account_required: 'Parent Circle needs a permanent signed-in account.',
  verified_guardian_required: "You'll need to finish guardian verification first.",
  invalid_parent_community_post: 'That post is empty or too long. Try shortening it.',
  invalid_parent_community_tag: 'That topic tag is too long.',
  invalid_parent_community_reaction: "That reaction didn't go through. Try again.",
  invalid_parent_community_reply: 'That reply is empty or too long.',
  parent_community_post_not_found: 'That post is no longer available.',
  parent_community_circle_unavailable: "Couldn't reach Parent Circle right now.",
  unknown: 'Something went wrong. Please try again.',
};

export default function ParentCircleRoute() {
  const { verificationState, isVerificationLoading } = useVerificationContext();
  const verified = isGuardianVerified(verificationState);
  const [posts, setPosts] = useState<ParentCommunityPost[]>([]);
  const [composerText, setComposerText] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ParentCommunityErrorCode | null>(null);

  const refreshFeed = useCallback(async () => {
    if (!verified) {
      setPosts([]);
      setLoadError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const result = await loadParentCommunityFeed();
    if (result.ok) {
      setPosts(result.data);
      setLoadError(null);
    } else {
      setPosts([]);
      setLoadError(result.code);
    }
    setLoading(false);
  }, [verified]);

  useEffect(() => {
    if (isVerificationLoading) return;
    void refreshFeed();
  }, [isVerificationLoading, refreshFeed]);

  async function handleSavePost(extra?: Partial<ParentCirclePost>): Promise<boolean> {
    const postText = (extra?.text ?? composerText).trim();
    if (!postText) return false;
    const result = await createParentCommunityPost(postText, extra?.circleTag);
    if (!result.ok) {
      Alert.alert('Could not post', ERROR_COPY[result.code]);
      return false;
    }
    setPosts(previous => [result.data, ...previous]);
    return true;
  }

  async function handleReact(id: string | number, reaction: string): Promise<void> {
    const postId = String(id);
    const result = await reactToParentCommunityPost(postId, reaction);
    if (!result.ok) {
      Alert.alert('Could not react', ERROR_COPY[result.code]);
      return;
    }
    setPosts(previous => previous.map(post => post.id === postId ? { ...post, reactions: result.data } : post));
  }

  async function handleReplySubmit(postId: string, body: string): Promise<boolean> {
    const result = await replyToParentCommunityPost(postId, body);
    if (!result.ok) {
      Alert.alert('Could not send reply', ERROR_COPY[result.code]);
      return false;
    }
    setPosts(previous => previous.map(post => post.id === postId ? { ...post, quietRepliesCount: result.data } : post));
    return true;
  }

  async function handleReportPost(id: string | number): Promise<boolean> {
    const result = await reportParentCommunityPost(String(id));
    if (!result.ok) {
      Alert.alert('Could not report post', ERROR_COPY[result.code]);
      return false;
    }
    return true;
  }

  if (isVerificationLoading || loading) {
    return <View style={styles.center}><ActivityIndicator color="#d97706" /></View>;
  }

  if (!verified) {
    return (
      <View style={styles.center}>
        <Text style={styles.gateEmoji}>🔒</Text>
        <Text style={styles.gateTitle}>Parent Circle is for verified guardians</Text>
        <Text style={styles.gateBody}>Finish guardian verification to post and react anonymously with other parents.</Text>
        <TouchableOpacity style={styles.gateBtn} onPress={() => router.push('/(auth)/guardian-verification' as never)}>
          <Text style={styles.gateBtnText}>Verify now</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={styles.center}>
        <Text style={styles.gateTitle}>Parent Circle could not load</Text>
        <Text style={styles.gateBody}>{ERROR_COPY[loadError]}</Text>
        <TouchableOpacity style={styles.gateBtn} onPress={() => void refreshFeed()}>
          <Text style={styles.gateBtnText}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <ParentCircleScreen
      parentCirclePosts={parentCirclePosts}
      parentCirclePostText={parentCirclePostText}
      setParentCirclePostText={setParentCirclePostText}
      saveParentCirclePost={saveParentCirclePost}
      reactToParentPost={(id: string | number, type: string) => reactToParentPost(id, type)}
      parentCirclePosts={communityToLocal(posts)}
      reportablePostIds={new Set(posts.map(post => String(post.id)))}
      allowSeedPosts={false}
      parentCirclePostText={composerText}
      setParentCirclePostText={setComposerText}
      saveParentCirclePost={handleSavePost}
      reactToParentPost={handleReact}
      onReplySubmit={handleReplySubmit}
      onReportPost={handleReportPost}
      setScreen={navigateTo}
      BottomNav={null}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, backgroundColor: '#0a1a14', alignItems: 'center', justifyContent: 'center', padding: 28 },
  gateEmoji: { fontSize: 40, marginBottom: 12 },
  gateTitle: { color: '#f5f0e8', fontSize: 18, fontWeight: '800', textAlign: 'center', marginBottom: 8 },
  gateBody: { color: '#a3b899', fontSize: 14, lineHeight: 21, textAlign: 'center', marginBottom: 22 },
  gateBtn: { backgroundColor: '#d97706', borderRadius: 18, paddingHorizontal: 22, paddingVertical: 12 },
  gateBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
});
