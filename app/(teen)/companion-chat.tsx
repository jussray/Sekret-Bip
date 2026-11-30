// app/(teen)/companion-chat.tsx
// Se’kret Bip — Persistent Companion Chat Route
//
// Registered under the (teen) route group so the root layout’s userSide
// guard protects it automatically — no extra auth logic needed here.
//
// Navigation:
//   router.push({
//     pathname: ‘/(teen)/companion-chat’,
//     params: { companion: selectedSekret, surface: ‘journal’ },
//   });
//
// Existing chat history uses a legacy companion/surface cache.
// Pages-launched chats do not read or write that cache or cloud session history.
//
// Safety integration (Phase 3):
//   - Pre-flight: checkTextBeforePost before every send
//   - Post-reply: if safetyFlag, surface SafetyExperienceSheet
//   - Post-reply: if suggestedComfortTool, show LoopNudge → Comfort
//
// Phase 3B additions:
//   - tone threaded from backend reply into ChatMsg and ChatBubble
//   - questionBudget tracked in state; pill shown when budget ≤ 1
//   - replySource ‘fallback’ shows amber trust indicator on companion row

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  ImageBackground,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { CompanionChatHeader } from '../../components/chat/CompanionChatHeader';
import { CompanionTypingIndicator } from '../../components/chat/CompanionTypingIndicator';
import { ChatBubble } from '../../components/chat/ChatBubble';
import { ChatInput } from '../../components/chat/ChatInput';
import { SafetyExperienceSheet } from '../../components/safety/SafetyExperienceSheet';
import AIDisclosureModal from '../../components/companions/AIDisclosureModal';
import { getSupabase } from '../../src/utils/supabase';
import {
  sendCompanionMessage,
  toCompanionId,
  COMPANION_PROFILES,
  type CompanionSurface,
} from '../../src/features/sekret/companionEngine';
import {
  checkTextBeforePost,
  checkForFlaggedItems,
  type SafetyExperience,
} from '../../src/features/safety/safetyCoordinator';
import {
  AVATARS,
  getRoomBg,
  getRoomPhase,
  normalizeCharacterKey,
  SEKRET_PROFILES,
  type Character,
} from '../../constants/theme';
import { syncOracleSession, loadOracleSession } from '../../src/utils/sync';
import { useAppContext } from '@/context/AppContext';

// ── Types ────────────────────────────────────────────────────────────────────────

export type ChatMsg = {
  id: string;
  from: 'companion' | 'user';
  text: string;
  time: string;
  /** Backend tone for companion messages — drives ChatBubble visual register. */
  tone?: string;
  /** True when the companion reply came from the fallback path. */
  isFallback?: boolean;
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function nowTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function buildHistoryKey(companionKey: string, surface: string): string {
  return `sekret:chat:history:${companionKey}:${surface}`;
}

async function loadHistory(key: string): Promise<ChatMsg[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as ChatMsg[]) : [];
  } catch {
    return [];
  }
}

async function persistHistory(key: string, msgs: ChatMsg[]): Promise<void> {
  try {
    // Keep last 100 messages to cap storage usage
    const trimmed = msgs.slice(-100);
    await AsyncStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // Non-fatal — history will reload from last saved checkpoint
  }
}

// ── Route ──────────────────────────────────────────────────────────────────────────

export default function CompanionChatScreen() {
  const params = useLocalSearchParams<{ companion?: string; surface?: string }>();
  const companionKey = typeof params.companion === 'string' ? params.companion : 'raylene';
  const surface = (typeof params.surface === 'string' ? params.surface : 'journal') as CompanionSurface;
  return <CompanionChatSession key={JSON.stringify([companionKey, surface])} companionKey={companionKey} surface={surface} />;
}

function CompanionChatSession({ companionKey, surface }: { companionKey: string; surface: CompanionSurface }) {
  const router = useRouter();
  const { mood } = useAppContext();

  // Resolve profile — fall back to 'raylene' for legacy keys
  const profileKey = companionKey in SEKRET_PROFILES ? companionKey : 'soft';
  const companionId = toCompanionId(companionKey);
  const profile = companionId === 'sekret'
    ? { ...COMPANION_PROFILES.sekret, name: 'Ja', greeting: "I'm Ja, an AI companion. What would you like to discuss?" }
    : SEKRET_PROFILES[profileKey];
  const charKey: Character = normalizeCharacterKey(profileKey);

  // Accent colour from COMPANION_PROFILES so ChatBubble can tint correctly.
  const accentColor = COMPANION_PROFILES[companionId]?.accentColor ?? '#a78bfa';

  // Room background, time-of-day aware
  const roomPhase = useMemo(() => getRoomPhase(), []);
  const bgSource  = useMemo(() => companionId === 'sekret' ? undefined : getRoomBg(charKey, roomPhase), [companionId, charKey, roomPhase]);

  // Companion portrait for header
  const portrait = companionId === 'sekret' ? null : (AVATARS[charKey]?.neutral ?? AVATARS[charKey]?.fullbody ?? null);

  // Per-companion + per-surface history key
  const storageKey = useMemo(
    () => buildHistoryKey(profileKey, surface),
    [profileKey, surface],
  );

  const isTemporaryPagesChat = surface === 'pages';

  async function persistConversation(next: ChatMsg[]): Promise<void> {
    if (!isTemporaryPagesChat) await persistHistory(storageKey, next);
  }

  // ── State ──────────────────────────────────────────────────────────────────────
  const [msgs, setMsgs]                           = useState<ChatMsg[]>([]);
  const [loading, setLoading]                     = useState(false);
  const [safetyExperience, setSafetyExperience]   = useState<SafetyExperience | null>(null);
  const [comfortNudge, setComfortNudge]           = useState<string | null>(null);
  const [teenGender, setTeenGender]               = useState<'girl' | 'boy' | 'other' | null>(null);
  const [showAiDisclosure, setShowAiDisclosure]   = useState(false);
  /**
   * questionBudget — how many questions the companion has left this session.
   * Initialised to null (unknown) and updated from each backend reply.
   * When ≤ 1 we show a subtle pill so the teen isn’t confused if the
   * companion stops asking questions.
   */
  const [questionBudget, setQuestionBudget] = useState<number | null>(null);
  const listRef = useRef<FlatList<ChatMsg>>(null);
  const sessionCountRef = useRef(0);

  // Load teen gender from profile so companions can tailor their responses
  useEffect(() => {
    if (isTemporaryPagesChat) return;
    let active = true;
    AsyncStorage.getItem('teen_profile_data').then(raw => {
      if (!active || !raw) return;
      try {
        const data = JSON.parse(raw) as { gender?: string };
        if (data.gender === 'girl' || data.gender === 'boy' || data.gender === 'other') {
          setTeenGender(data.gender as 'girl' | 'boy' | 'other');
        }
      } catch { /* ignore */ }
    });
    return () => { active = false; };
  }, [isTemporaryPagesChat]);

  // App Store requirement + Trust-08: disclose AI status once, ever, on first
  // companion message. Best-effort — never blocks chat if the check fails.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const supabase = getSupabase();
        if (!supabase) return;
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data } = await supabase
          .from('profiles')
          .select('ai_disclosure_accepted_at')
          .eq('id', user.id)
          .single();
        if (active && !data?.ai_disclosure_accepted_at) {
          setShowAiDisclosure(true);
        }
      } catch (e) {
        // Non-blocking — disclosure check is best-effort.
        console.warn('AI_DISCLOSURE_STATUS_UNAVAILABLE');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Temporary Pages sessions never restore local or cloud conversation history.
  useEffect(() => {
    let mounted = true;
    const welcome: ChatMsg = {
      id: 'welcome',
      from: 'companion',
      text: profile.greeting,
      time: nowTime(),
    };
    if (isTemporaryPagesChat) {
      setMsgs([welcome]);
      return;
    }
    (async () => {
      const saved = await loadHistory(storageKey);
      if (!mounted) return;
      if (saved.length > 0) {
        setMsgs(saved);
        loadOracleSession(profileKey).then(cloud => {
          if (mounted && cloud) sessionCountRef.current = cloud.sessionCount;
        });
        return;
      }
      const cloud = await loadOracleSession(profileKey);
      if (!mounted) return;
      if (cloud?.memory?.recentMessages) {
        const restored = cloud.memory.recentMessages as ChatMsg[];
        sessionCountRef.current = cloud.sessionCount;
        setMsgs(restored);
        await persistHistory(storageKey, restored);
        return;
      }
      setMsgs([welcome]);
      void persistHistory(storageKey, [welcome]);
    })();
    return () => { mounted = false; };
  }, [isTemporaryPagesChat, storageKey, profile.greeting, profileKey]);

  // ── Send ──────────────────────────────────────────────────────────────────────────
  const handleSend = async (text: string) => {
    if (!text.trim() || loading) return;

    // Pre-flight: client-side safety check before any network call
    const preflight = checkTextBeforePost(text.trim(), companionId);
    if (preflight) {
      setSafetyExperience(preflight);
    }

    const userMsg: ChatMsg = {
      id:   String(Date.now()),
      from: 'user',
      text: text.trim(),
      time: nowTime(),
    };

    const withUser = [...msgs, userMsg];
    setMsgs(withUser);
    setLoading(true);
    await persistConversation(withUser);

    try {
      const result = await sendCompanionMessage({
        companionId,
        surface,
        mood: isTemporaryPagesChat ? undefined : mood ?? undefined,
        text: userMsg.text,
        teenGender: isTemporaryPagesChat ? null : teenGender,
        history: msgs.map((m) => ({
          role: m.from === 'user' ? ('user' as const) : ('assistant' as const),
          content: m.text,
        })),
      });

      const replyText = result.reply;
      if (!replyText.trim()) throw new Error('Empty reply');

      // Thread backend metadata into the message so ChatBubble can use it.
      const companionMsg: ChatMsg = {
        id:         String(Date.now() + 1),
        from:       'companion',
        text:       replyText,
        time:       nowTime(),
        tone:       result.tone,
        isFallback: result.replySource === 'fallback',
      };

      const final = [...withUser, companionMsg];
      setMsgs(final);
      await persistConversation(final);

      // Update question budget from backend.
      if (typeof result.questionBudget === 'number') {
        setQuestionBudget(result.questionBudget);
      }

      // Post-reply safety surface.
      if (result.safetyFlag && !preflight) {
        const flagged = await checkForFlaggedItems(companionId);
        if (flagged) setSafetyExperience(flagged);
      }

      // Post-reply: comfort nudge.
      if (result.suggestedComfortTool && !preflight) {
        setComfortNudge(result.suggestedComfortTool);
      }

      // Only established non-Pages surfaces retain the legacy cloud session sync.
      if (!isTemporaryPagesChat) {
        sessionCountRef.current += 1;
        syncOracleSession(
          profileKey,
          { recentMessages: final.slice(-20), surface },
          sessionCountRef.current,
        );
      }
    } catch {
      console.warn('Companion reply unavailable; delivery not confirmed');
      const errMsg: ChatMsg = {
        id:   String(Date.now() + 1),
        from: 'companion',
        text: `${profile.name} couldn't connect right now. Your message is visible here; you can try again.`,
        time: nowTime(),
      };
      const final = [...withUser, errMsg];
      setMsgs(final);
      await persistConversation(final);
    } finally {
      setLoading(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────────────
  return (
    <ImageBackground source={bgSource} style={s.root} resizeMode="cover">
      <LinearGradient
        colors={['rgba(20,10,40,0.42)', 'rgba(12,6,28,0.90)']}
        style={StyleSheet.absoluteFill}
      />
      <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>

        <CompanionChatHeader
          name={profile.name}
          title={profile.title}
          emoji={profile.emoji}
          portrait={portrait}
          onBack={() => router.back()}
        />
        {isTemporaryPagesChat ? (
          <View style={s.privacyNote}>
            <Text style={s.privacyNoteText}>
              This Pages chat isn't added to local chat history or cloud session history. Your page and draft aren't attached. Sent messages are processed to generate AI replies.
            </Text>
          </View>
        ) : null}

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={s.flex}
          keyboardVerticalOffset={0}
        >
          <FlatList
            ref={listRef}
            data={msgs}
            keyExtractor={(m) => m.id}
            renderItem={({ item }) => (
              <View>
                <ChatBubble
                  from={item.from}
                  text={item.text}
                  time={item.time}
                  accentColor={item.from === 'companion' ? accentColor : undefined}
                  tone={item.tone}
                />
                {/* Fallback indicator — amber dot when companion used fallback path */}
                {item.from === 'companion' && item.isFallback && (
                  <View style={s.fallbackRow}>
                    <View style={[s.fallbackDot, { backgroundColor: accentColor }]} />
                    <Text style={s.fallbackText}>connection was spotty</Text>
                  </View>
                )}
              </View>
            )}
            contentContainerStyle={s.msgList}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() =>
              listRef.current?.scrollToEnd({ animated: true })
            }
          />

          {loading && (
            <CompanionTypingIndicator name={profile.name} emoji={profile.emoji} />
          )}

          {/* Question budget pill — shown when companion is near their question limit */}
          {questionBudget !== null && questionBudget <= 1 && !loading && (
            <View style={s.budgetPill}>
              <Text style={s.budgetText}>
                {profile.name} is just listening right now
              </Text>
            </View>
          )}

          {/* Loop nudge: companion suggested Comfort after heavy reply */}
          {comfortNudge && !loading && (
            <View style={s.nudgeWrap}>
              <Text style={s.nudgeText}>
                {profile.name} thinks Comfort might help right now
              </Text>
              <View style={s.nudgeRow}>
                <TouchableOpacity
                  style={s.nudgeBtn}
                  onPress={() => {
                    setComfortNudge(null);
                    router.push('/(teen)/comfort');
                  }}
                >
                  <Text style={s.nudgeBtnLabel}>Go to Comfort</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={s.nudgeDismiss}
                  onPress={() => setComfortNudge(null)}
                >
                  <Text style={s.nudgeDismissLabel}>Stay here</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          <ChatInput onSend={handleSend} disabled={loading} />
        </KeyboardAvoidingView>
      </SafeAreaView>

      {safetyExperience && (
        <SafetyExperienceSheet
          experience={safetyExperience}
          onDismiss={() => setSafetyExperience(null)}
        />
      )}

      <AIDisclosureModal
        visible={showAiDisclosure}
        companionName={profile.name}
        onAccept={() => setShowAiDisclosure(false)}
      />
    </ImageBackground>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root:    { flex: 1 },
  safe:    { flex: 1 },
  flex:    { flex: 1 },
  privacyNote: { marginHorizontal: 16, marginVertical: 6, padding: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.07)' },
  privacyNoteText: { color: '#e2dbee', fontSize: 12, lineHeight: 18 },
  msgList: { paddingHorizontal: 16, paddingVertical: 12, paddingBottom: 8 },

  fallbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 18,
    marginTop: -2,
    marginBottom: 6,
    gap: 5,
  },
  fallbackDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    opacity: 0.6,
  },
  fallbackText: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.28)',
    fontStyle: 'italic',
  },

  budgetPill: {
    alignSelf: 'center',
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  budgetText: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.38)',
    fontStyle: 'italic',
  },

  nudgeWrap: {
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  nudgeText: {
    color: 'rgba(255,255,255,0.70)',
    fontSize: 13,
    marginBottom: 10,
    textAlign: 'center',
  },
  nudgeRow: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'center',
  },
  nudgeBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: 'rgba(167,139,250,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(167,139,250,0.35)',
  },
  nudgeBtnLabel: {
    color: '#e9d5ff',
    fontSize: 13,
    fontWeight: '600',
  },
  nudgeDismiss: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  nudgeDismissLabel: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 13,
  },
});
