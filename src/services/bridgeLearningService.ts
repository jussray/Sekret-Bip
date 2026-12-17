import { backendAuthHeaders } from '@/utils/backendAuth';
import { isRelationshipFeatureAvailable } from '@/constants/relationshipFeatureFlags';
import type { RelationshipResult } from '@/types/relationshipLayer';
import type { BridgeLearningSession } from '@/features/bridgeLearning/types';
import { getSupabase } from '@/utils/supabase';

type Audience = 'founder' | 'internal' | 'beta' | 'public';

function unavailable<T>(): RelationshipResult<T> {
  return { ok: false, code: 'not_configured', message: 'Bridge Learning is not available yet.' };
}

function enabled(audience: Audience): boolean {
  return isRelationshipFeatureAvailable('bridgeLearning', audience);
}

export async function createBridgeLearningSession(input: {
  parentLinkId: string; subject: string; topic: string; expiresAt?: string | null;
}, audience: Audience = 'public'): Promise<RelationshipResult<{ sessionId: string }>> {
  if (!enabled(audience)) return unavailable();
  if (!input.parentLinkId.trim() || !input.subject.trim() || !input.topic.trim()) {
    return { ok: false, code: 'invalid_input', message: 'Choose a linked parent, subject, and topic.' };
  }
  const sb = getSupabase();
  if (!sb) return unavailable();
  const { data, error } = await sb.rpc('create_bridge_learning_session', {
    p_parent_link_id: input.parentLinkId,
    p_subject: input.subject.trim(),
    p_topic: input.topic.trim(),
    p_expires_at: input.expiresAt ?? null,
  });
  if (error || typeof data !== 'string') {
    return { ok: false, code: 'server_error', message: 'Could not start the shared learning session.', retryable: true };
  }
  return { ok: true, value: { sessionId: data } };
}

export async function listBridgeLearningSessions(
  audience: Audience = 'public',
): Promise<RelationshipResult<BridgeLearningSession[]>> {
  if (!enabled(audience)) return unavailable();
  const sb = getSupabase();
  if (!sb) return unavailable();
  const { data, error } = await sb.from('bridge_learning_sessions')
    .select('id,parent_link_id,teen_user_id,parent_user_id,subject,topic,state,initiated_by,created_at,updated_at,expires_at,accepted_at,accepted_by,completed_at,revoked_at')
    .order('updated_at', { ascending: false });
  if (error) return { ok: false, code: 'server_error', message: 'Could not load shared learning sessions.', retryable: true };
  return { ok: true, value: (data ?? []).map((row: any) => ({
    id: row.id, parentLinkId: row.parent_link_id, teenUserId: row.teen_user_id,
    parentUserId: row.parent_user_id, subject: row.subject, topic: row.topic,
    state: row.state, visibility: 'shared_pair', initiatedBy: row.initiated_by,
    createdAt: row.created_at, updatedAt: row.updated_at, expiresAt: row.expires_at,
    completedAt: row.completed_at, revokedAt: row.revoked_at,
  })) };
}

export async function acceptBridgeLearningSession(
  sessionId: string,
  audience: Audience = 'public',
): Promise<RelationshipResult<{ accepted: boolean }>> {
  if (!enabled(audience)) return unavailable();
  const sb = getSupabase();
  if (!sb) return unavailable();
  const { data, error } = await sb.rpc('accept_bridge_learning_session', { p_session_id: sessionId });
  if (error) return { ok: false, code: 'server_error', message: 'Could not accept the learning session.', retryable: true };
  return { ok: true, value: { accepted: data === true } };
}

export async function revokeBridgeLearningSession(
  sessionId: string,
  audience: Audience = 'public',
): Promise<RelationshipResult<{ revoked: boolean }>> {
  if (!enabled(audience)) return unavailable();
  const sb = getSupabase();
  if (!sb) return unavailable();
  const { data, error } = await sb.rpc('revoke_bridge_learning_session', { p_session_id: sessionId });
  if (error) return { ok: false, code: 'server_error', message: 'Could not revoke the learning session.', retryable: true };
  return { ok: true, value: { revoked: data === true } };
}

export interface BridgeTutorReply { reply: string; strategyKey: string; needsOutsideHelp: boolean; }
export async function teachBridgeLearning(input: { sessionId: string; message: string; strategyKey?: string }, audience: Audience = 'public'): Promise<RelationshipResult<BridgeTutorReply>> {
  if (!enabled(audience)) return unavailable();
  const base = ((process.env as Record<string, string | undefined>).EXPO_PUBLIC_BACKEND_URL ?? '').replace(/\/$/, '');
  if (!base) return unavailable();
  if (!input.sessionId.trim() || !input.message.trim() || input.message.length > 2000) return { ok: false, code: 'invalid_input', message: 'Enter a short learning question.' };
  try {
    const headers = await backendAuthHeaders();
    const response = await fetch(`${base}/api/bridge/learning/teach`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({sessionId: input.sessionId, message: input.message.trim(), strategyKey: input.strategyKey}) });
    if (!response.ok) return { ok: false, code: 'ai_unavailable', message: 'The shared tutor is unavailable.', retryable: response.status >= 500 };
    const value = await response.json();
    if (!value || typeof value.reply !== 'string' || typeof value.strategyKey !== 'string' || typeof value.needsOutsideHelp !== 'boolean') return { ok: false, code: 'ai_unavailable', message: 'The tutor response could not be validated.' };
    return { ok: true, value: {reply:value.reply,strategyKey:value.strategyKey,needsOutsideHelp:value.needsOutsideHelp} };
  } catch { return { ok: false, code: 'ai_unavailable', message: 'Could not reach the shared tutor.', retryable: true }; }
}
