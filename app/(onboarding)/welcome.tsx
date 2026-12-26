import React, { useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { trackAnalyticsEvent } from '@/utils/telemetry';

import { useAppContext } from '@/context/AppContext';
import { useOnboarding } from '@/context/OnboardingContext';
import { ONBOARDING_SIDE_KEY } from '@/services/auth/postAuthBootstrap';
import {
  AGE_ASSURANCE_STORAGE_KEYS,
  AGE_OPTIONS,
  decideAgeAssurance,
  type AgeBucket,
} from '@/features/onboarding/ageAssurance';

const PURPLE     = '#7c3aed';
const PURPLE_DIM = '#4c1d95';
const BG         = '#080B1A';
const TEXT       = '#f3f3f5';
const MUTED      = '#c9bdd8';
const ACCENT     = '#c4b5fd';
const GOLD       = '#FFD16B';
const WARNING    = '#facc15';

export default function Welcome() {
  const { setUserSide } = useAppContext();
  const { advance } = useOnboarding();
  const [selected, setSelected] = useState<AgeBucket | null>(null);
  const { width, height } = useWindowDimensions();
  const compactGate = width < 360 || height < 700;

  const decision = useMemo(
    () => (selected ? decideAgeAssurance(selected) : null),
    [selected],
  );

  async function persistDecision(ageDecision: NonNullable<typeof decision>) {
    await AsyncStorage.multiSet([
      [AGE_ASSURANCE_STORAGE_KEYS.bucket, ageDecision.ageBucket],
      [AGE_ASSURANCE_STORAGE_KEYS.status, ageDecision.status],
      [AGE_ASSURANCE_STORAGE_KEYS.method, ageDecision.method],
      [AGE_ASSURANCE_STORAGE_KEYS.guardianRequired, String(ageDecision.guardianRequired)],
      [AGE_ASSURANCE_STORAGE_KEYS.rawEvidenceStored, 'false'],
      [ONBOARDING_SIDE_KEY, ageDecision.nextSide],
    ]);
  }

  async function handleContinue() {
    if (!decision) return;

    await persistDecision(decision);
    setUserSide(decision.nextSide);

    void trackAnalyticsEvent('teen_age_selected', {
      age_band: decision.ageBucket,
    });

    if (decision.allowed) {
      await advance('age_verified', {
        age_bucket: decision.ageBucket,
        age_verification_status: decision.status,
        age_verification_method: decision.method,
        guardian_required: decision.guardianRequired,
        raw_evidence_stored: false,
      });
    }

    router.push(decision.nextRoute as never);
  }

  async function handleParent() {
    await AsyncStorage.setItem(ONBOARDING_SIDE_KEY, 'parent');
    setUserSide('parent');
    void trackAnalyticsEvent('teen_age_selected', {
      age_band: 'parent',
    });
    await advance('role_selected', { role: 'parent' });
    router.push('/(onboarding)/parent-splash');
  }

  return (
    <View style={styles.root}>
      <View style={styles.bgDot1} pointerEvents="none" />
      <View style={styles.bgDot2} pointerEvents="none" />

      <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, compactGate && styles.contentCompact]} showsVerticalScrollIndicator>
        <View style={[styles.logoWrap, compactGate && styles.logoWrapCompact]}>
          <Text style={[styles.logoMark, compactGate && styles.logoMarkCompact]}>Bip</Text>
          <Text style={[styles.logoHeart, compactGate && styles.logoHeartCompact]}>💜</Text>
        </View>
        <Text style={[styles.wordmark, compactGate && styles.wordmarkCompact]}>Se'kret Bip</Text>

        <Text style={[styles.title, compactGate && styles.titleCompact]}>Your space.{`\n`}Your story.</Text>
        <Text style={[styles.body, compactGate && styles.bodyCompact]}>
          Explore your world in Bip. Choose your age range to get started. No ID or birthday needed here.
        </Text>

        <View style={[styles.promiseCard, compactGate && styles.promiseCardCompact]}>
          <Text style={styles.promiseTitle}>Your space, with safety built in.</Text>
          <Text style={styles.promiseText}>
            We use your age range to guide you to the right space. A parent or guardian helps when required.
          </Text>
        </View>

        <Text style={[styles.sectionTitle, compactGate && styles.sectionTitleCompact]}>Choose your age range</Text>
        <View style={styles.options}>
          {AGE_OPTIONS.map(opt => (
            <TouchableOpacity
              key={opt.id}
              activeOpacity={0.84}
              onPress={() => setSelected(opt.id)}
              style={[styles.option, selected === opt.id && styles.optionActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: selected === opt.id }}
            >
              <Text style={[styles.optionText, selected === opt.id && styles.optionTextActive]}>{opt.label}</Text>
              <Text style={styles.optionHelper}>{opt.helper}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {decision ? (
          <View style={[styles.decisionCard, !decision.allowed && styles.blockedCard]}>
            <Text style={[styles.decisionTitle, !decision.allowed && styles.blockedTitle]}>
              {decision.allowed ? "You're ready for the next step" : 'A parent needs to help'}
            </Text>
            <Text style={styles.decisionText}>{decision.message}</Text>
          </View>
        ) : null}

        <View style={styles.companionRow}>
          {['💜 Suhana', '💙 Sy', '☁️ Cloud', '🌙 Night'].map(label => (
            <View key={label} style={styles.companionChip}>
              <Text style={styles.companionText}>{label}</Text>
            </View>
          ))}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.footerInner}>
          <TouchableOpacity
            disabled={!decision}
            style={[styles.btn, !decision && styles.btnDisabled]}
            activeOpacity={0.85}
            onPress={handleContinue}
            accessibilityRole="button"
            accessibilityLabel={decision?.actionLabel ?? 'Select an age range to continue'}
          >
            <Text style={styles.btnText}>{decision?.actionLabel ?? 'Select an age range to continue'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={handleParent} style={styles.parentLink} accessibilityRole="link" accessibilityLabel="I'm a parent">
            <Text style={styles.parentLinkText}>I'm a parent →</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root:          { flex: 1, backgroundColor: BG, overflow: 'hidden' },
  bgDot1:        { position: 'absolute', width: 340, height: 340, borderRadius: 170, backgroundColor: '#4338CA28', top: -80, right: -100 },
  bgDot2:        { position: 'absolute', width: 260, height: 260, borderRadius: 130, backgroundColor: '#7c3aed20', bottom: 60, left: -80 },
  scroll:        { flex: 1, minHeight: 0 },
  content:       { flexGrow: 1, width: '100%', maxWidth: 760, alignSelf: 'center', paddingTop: Platform.OS === 'ios' ? 56 : 28, paddingHorizontal: 24, paddingBottom: 28, alignItems: 'flex-start' },
  contentCompact: { paddingTop: 14, paddingHorizontal: 20 },
  logoWrapCompact: { width: 44, height: 44, borderRadius: 14, marginBottom: 6 },
  logoMarkCompact: { fontSize: 15 },
  logoHeartCompact: { fontSize: 8, bottom: 4, right: 5 },
  wordmarkCompact: { fontSize: 16, marginBottom: 8 },
  titleCompact: { fontSize: 30, lineHeight: 34, marginBottom: 8 },
  bodyCompact: { fontSize: 14, lineHeight: 20, marginBottom: 12 },
  promiseCardCompact: { padding: 10, marginBottom: 10 },
  sectionTitleCompact: { marginBottom: 8 },
  logoWrap:      { width: 64, height: 64, borderRadius: 20, backgroundColor: PURPLE_DIM, alignItems: 'center', justifyContent: 'center', marginBottom: 12, shadowColor: PURPLE, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.45, shadowRadius: 18, elevation: 12 },
  logoMark:      { color: '#fff', fontSize: 20, fontWeight: '900', letterSpacing: -0.5 },
  logoHeart:     { fontSize: 11, position: 'absolute', bottom: 8, right: 9 },
  wordmark:      { color: GOLD, fontSize: 20, fontWeight: '800', letterSpacing: 0.6, marginBottom: 18 },
  title:         { color: TEXT, fontFamily: Platform.select({ android: 'serif', default: 'Georgia' }), fontSize: 42, fontWeight: '700', lineHeight: 48, marginBottom: 12 },
  body:          { color: '#c5bbcf', fontSize: 15, lineHeight: 24, marginBottom: 18 },
  promiseCard:   { width: '100%', borderRadius: 20, borderWidth: 1, borderColor: '#E8BB6248', backgroundColor: '#16132E', padding: 16, marginBottom: 18 },
  promiseTitle:  { color: TEXT, fontSize: 14, fontWeight: '900', marginBottom: 6 },
  promiseText:   { color: '#d2c7dd', fontSize: 12, lineHeight: 18 },
  sectionTitle:  { color: ACCENT, fontSize: 12, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 12 },
  options:       { width: '100%', gap: 10 },
  option:        { minHeight: 68, borderRadius: 16, borderWidth: 1.5, borderColor: '#C4B5FD35', backgroundColor: '#14132C', alignItems: 'flex-start', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  optionActive:  { borderColor: GOLD, backgroundColor: '#35214F' },
  optionText:    { color: ACCENT, fontSize: 19, fontWeight: '900' },
  optionTextActive: { color: TEXT },
  optionHelper:  { color: MUTED, fontSize: 12, lineHeight: 18, textAlign: 'left', marginTop: 3 },
  decisionCard:  { width: '100%', borderRadius: 18, borderWidth: 1, borderColor: '#ffffff12', backgroundColor: '#ffffff08', padding: 14, marginTop: 16 },
  blockedCard:   { borderColor: '#facc1540', backgroundColor: '#facc1512' },
  decisionTitle: { color: ACCENT, fontSize: 13, fontWeight: '900', marginBottom: 4 },
  blockedTitle:  { color: WARNING },
  decisionText:  { color: '#b9afc5', fontSize: 12, lineHeight: 18 },
  companionRow:  { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 24 },
  companionChip: { borderRadius: 999, borderWidth: 1, borderColor: '#ffffff15', paddingHorizontal: 12, paddingVertical: 7 },
  companionText: { color: ACCENT, fontSize: 12, fontWeight: '700' },
  footer:        { flexShrink: 0, backgroundColor: '#100D24', borderTopWidth: 1, borderTopColor: '#C4B5FD35' },
  footerInner:   { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 36 : 16 },
  btn:           { height: 58, borderRadius: 20, backgroundColor: PURPLE, alignItems: 'center', justifyContent: 'center', marginBottom: 12, shadowColor: PURPLE, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 12, elevation: 8 },
  btnDisabled:   { backgroundColor: '#3E345F', shadowOpacity: 0 },
  btnText:       { color: '#fff', fontSize: 16, fontWeight: '900' },
  parentLink:    { alignItems: 'center', paddingVertical: 8 },
  parentLinkText: { color: ACCENT, fontSize: 13, fontWeight: '700' },
});
