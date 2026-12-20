import { sendBridgePushAlert } from '@/services/pushAlerts';
import {
  loadBridgeResponsePreference,
  type BridgeResponsePreference,
} from '@/features/bridge/responsePreference';
import { getSupabase } from './supabase';
import {
  generateInviteCode,
  redeemInviteCodeResult,
  fetchLinkedTeenId as fetchLinkedTeenIdBase,
} from './parentLink';

async function permanentUid(): Promise<string | null> {
  const sb = getSupabase();
  if (!sb) return null;
  try {
    const { data, error } = await sb.auth.getUser();
    if (error) return null;
    const user = data?.user;
    if (!user || user.is_anonymous) return null;
    return user.id;
  } catch {
    return null;
  }
}

export async function createParentLink(): Promise<string | null> {
  return generateInviteCode();
}

export async function redeemParentLink(code: string): Promise<'pending' | 'not_found' | 'error'> {
  try {
    const result = await redeemInviteCodeResult(code);
    if (result.ok) return result.value.status === 'pending' ? 'pending' : 'error';
    if (result.code === 'invalid_code' || result.code === 'expired_or_used') return 'not_found';
    return 'error';
  } catch {
    return 'error';
  }
}

export async function fetchLinkedTeenId(): Promise<string | null> {
  return fetchLinkedTeenIdBase();
}

export type { BridgeResponsePreference } from '@/features/bridge/responsePreference';

export interface BridgeSignal {
  id: number;
  share_type: string;
  conv_mode: string | null;
  response_preference: BridgeResponsePreference | null;
  char_key: string;
  sent_at: string;
  created_at: string;
}

export interface ParentNote {
  id: string;
  content: string;
  sent_at: string;
  seen_by_teen: boolean;
}

export type ParentNotesReadFailure =
  | 'service-unavailable'
  | 'not-authenticated'
  | 'query-failed';

export type ParentNotesReadResult =
  | { ok: true; notes: ParentNote[] }
  | { ok: false; notes: []; reason: ParentNotesReadFailure };

export type BridgeSignalsReadResult =
  | { ok: true; signals: BridgeSignal[] }
  | { ok: false; signals: []; reason: 'service-unavailable' | 'query-failed' };

export type BridgeSignalWriteResult =
  | { ok: true }
  | { ok: false; reason: 'service-unavailable' | 'not-authenticated' | 'insert-failed' };

export interface ParentEngagement {
  notesSent: number;
  tipsRead: number;
  daysActive: number;
  bridgeUsed: boolean;
}

export async function sendBridgeSignal(params: {
  shareType: string;
  convMode: string | null;
  responsePreference?: BridgeResponsePreference | null;
  charKey: 'raylene' | 'rylane';
}): Promise<BridgeSignalWriteResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, reason: 'service-unavailable' };

  const userId = await permanentUid();
  if (!userId) return { ok: false, reason: 'not-authenticated' };

  try {
    const responsePreference = params.responsePreference ?? await loadBridgeResponsePreference();
    const { error } = await sb.from('bridge_signals').insert({
      teen_user_id: userId,
      char_key: params.charKey,
      share_type: params.shareType,
      conv_mode: params.convMode ?? null,
      response_preference: responsePreference,
      sent_at: new Date().toISOString(),
    });
    if (error) return { ok: false, reason: 'insert-failed' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'insert-failed' };
  }
}

async function readParentNotes(
  ownerColumn: 'teen_user_id' | 'parent_user_id',
  limit: number,
  teenUserId?: string,
): Promise<ParentNotesReadResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, notes: [], reason: 'service-unavailable' };

  const userId = await permanentUid();
  if (!userId) return { ok: false, notes: [], reason: 'not-authenticated' };

  try {
    let query = sb
      .from('parent_notes')
      .select('id, content, sent_at, seen_by_teen')
      .eq(ownerColumn, userId);

    if (teenUserId) query = query.eq('teen_user_id', teenUserId);

    const { data, error } = await query
      .order('sent_at', { ascending: false })
      .limit(limit);

    if (error) return { ok: false, notes: [], reason: 'query-failed' };
    return { ok: true, notes: (data ?? []) as ParentNote[] };
  } catch {
    return { ok: false, notes: [], reason: 'query-failed' };
  }
}

export async function fetchParentNotesResult(): Promise<ParentNotesReadResult> {
  return readParentNotes('teen_user_id', 20);
}

export async function fetchParentSentNotesResult(teenUserId?: string): Promise<ParentNotesReadResult> {
  return readParentNotes('parent_user_id', 30, teenUserId);
}

export async function fetchParentNotes(): Promise<ParentNote[]> {
  const result = await fetchParentNotesResult();
  return result.notes;
}

export async function fetchParentSentNotes(teenUserId?: string): Promise<ParentNote[]> {
  const result = await fetchParentSentNotesResult(teenUserId);
  return result.notes;
}

export async function markParentNoteSeen(id: string): Promise<boolean> {
  const sb = getSupabase();
  if (!sb || !id || !await permanentUid()) return false;
  try {
    const { error } = await sb.from('parent_notes').update({ seen_by_teen: true }).eq('id', id);
    return !error;
  } catch {
    return false;
  }
}

export async function subscribeToParentNotes(
  onNew: (note: ParentNote) => void,
): Promise<() => void> {
  const sb = getSupabase();
  const userId = await permanentUid();
  if (!sb || !userId) return () => {};
  const channel = sb.channel(`parent-notes-${userId}`).on(
    'postgres_changes',
    { event: 'INSERT', schema: 'public', table: 'parent_notes', filter: `teen_user_id=eq.${userId}` },
    payload => onNew(payload.new as ParentNote),
  ).subscribe();
  return () => { void sb.removeChannel(channel); };
}

export async function fetchBridgeSignalsResult(teenId: string): Promise<BridgeSignalsReadResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, signals: [], reason: 'service-unavailable' };
  if (!teenId) return { ok: true, signals: [] };
  if (!await permanentUid()) return { ok: false, signals: [], reason: 'query-failed' };
  try {
    const { data, error } = await sb
      .from('bridge_signals')
      .select('id, share_type, conv_mode, response_preference, char_key, sent_at, created_at')
      .eq('teen_user_id', teenId)
      .order('sent_at', { ascending: false })
      .limit(30);
    if (error) return { ok: false, signals: [], reason: 'query-failed' };
    return { ok: true, signals: (data ?? []) as BridgeSignal[] };
  } catch {
    return { ok: false, signals: [], reason: 'query-failed' };
  }
}

export async function fetchBridgeSignals(teenId: string): Promise<BridgeSignal[]> {
  const result = await fetchBridgeSignalsResult(teenId);
  return result.signals;
}

export async function sendParentNote(teenId: string, content: string): Promise<boolean> {
  const sb = getSupabase();
  const userId = await permanentUid();
  if (!sb || !userId || !teenId || !content.trim()) return false;
  try {
    const { error } = await sb.from('parent_notes').insert({
      teen_user_id: teenId,
      parent_user_id: userId,
      content: content.trim(),
      sent_at: new Date().toISOString(),
    });

    if (error) return false;

    void sendBridgePushAlert({
      event: 'parent_bridge_reply',
      teenId,
    });

    return true;
  } catch {
    return false;
  }
}

export async function fetchParentEngagement(): Promise<ParentEngagement | null> {
  const sb = getSupabase();
  const userId = await permanentUid();
  if (!sb || !userId) return null;
  const [notesRes, engagementRes] = await Promise.all([
    sb.from('parent_notes').select('id', { count: 'exact', head: true }).eq('parent_user_id', userId),
    sb.from('parent_engagement').select('*').eq('parent_user_id', userId).maybeSingle(),
  ]);
  return {
    notesSent: notesRes.count ?? 0,
    tipsRead: (engagementRes.data as any)?.tips_read ?? 0,
    daysActive: (engagementRes.data as any)?.days_active ?? 0,
    bridgeUsed: (engagementRes.data as any)?.bridge_used ?? false,
  };
}

export async function subscribeToBridgeSignals(
  teenId: string,
  onNew: (signal: BridgeSignal) => void,
): Promise<() => void> {
  const sb = getSupabase();
  const userId = await permanentUid();
  if (!sb || !userId || !teenId) return () => {};
  const channel = sb.channel(`bridge-signals-${teenId}`).on(
    'postgres_changes',
    { event: 'INSERT', schema: 'public', table: 'bridge_signals', filter: `teen_user_id=eq.${teenId}` },
    payload => onNew(payload.new as BridgeSignal),
  ).subscribe();
  return () => { void sb.removeChannel(channel); };
}
