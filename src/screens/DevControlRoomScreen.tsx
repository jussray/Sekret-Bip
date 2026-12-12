import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { useVerificationContext } from '@/context/VerificationContext';
import DevControlRoomWorkspace from './DevControlRoomWorkspace';
import FounderOperatorPanel from '@/features/control-room/FounderOperatorPanel';
import PromptOsPanel from '@/features/control-room/PromptOsPanel';
import GuardianReviewsPanel from '@/features/control-room/GuardianReviewsPanel';
import WorkerPanel from '@/features/control-room/WorkerPanel';
import SocialProvisioningLabPanel from '@/features/control-room/SocialProvisioningLabPanel';
import FallbackTelemetryPanel from '@/features/control-room/FallbackTelemetryPanel';
import { getCurrentFounderProfile, isFounderProfile, type FounderProfile } from '@/services/founderAudit';

type ControlRoomSurface = 'founder-operator' | 'operations' | 'fallbacks' | 'guardian-reviews' | 'prompt-os' | 'worker' | 'social-lab';

export default function DevControlRoomScreen() {
  const { isAuthResolved, isAuthenticated, session } = useVerificationContext();
  const userId = isAuthenticated ? session?.user.id : undefined;

  if (!isAuthResolved) {
    return <View style={styles.center}>
      <ActivityIndicator color="#a78bfa" />
      <Text style={styles.muted}>Checking sign-in…</Text>
    </View>;
  }
  if (!userId) {
    return <View style={styles.center}>
      <Text style={styles.lockTitle}>Sign in to Founder Control Room</Text>
      <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={() => router.replace('/(auth)/login')}>
        <Text style={styles.primaryText}>Sign in</Text>
      </TouchableOpacity>
    </View>;
  }

  return <FounderControlRoomSession key={userId} userId={userId} />;
}

function FounderControlRoomSession({ userId }: { userId: string }) {
  const [surface, setSurface] = useState<ControlRoomSurface>('founder-operator');
  const [profile, setProfile] = useState<FounderProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void getCurrentFounderProfile()
      .then(value => {
        if (active) setProfile(value?.user_id === userId ? value : null);
      })
      .catch(() => {
        if (active) setProfile(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  if (loading) {
    return <View style={styles.center}>
      <ActivityIndicator color="#a78bfa" />
      <Text style={styles.muted}>Opening Founder Control Room…</Text>
    </View>;
  }

  if (!isFounderProfile(profile)) {
    return <View style={styles.center}>
      <Text style={styles.lock}>🔒</Text>
      <Text style={styles.lockTitle}>Developer tools locked</Text>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Back to Bip"
        style={styles.primary}
        onPress={() => router.replace('/')}
      >
        <Text style={styles.primaryText}>Back to Bip</Text>
      </TouchableOpacity>
    </View>;
  }

  return <View style={styles.root}>
    <View style={styles.switcher}>
      {([
        ['founder-operator', 'Operator'],
        ['operations', 'Operations'],
        ['fallbacks', 'Fallbacks'],
        ['guardian-reviews', 'Guardians'],
        ['prompt-os', 'Prompt OS'],
        ['worker', 'Worker'],
      ] as const).map(([id, label]) => (
        <TouchableOpacity
          key={id}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ selected: surface === id }}
          style={[styles.button, surface === id && styles.active]}
          onPress={() => setSurface(id)}
        >
          <Text style={[styles.label, surface === id && styles.activeLabel]}>{label}</Text>
        </TouchableOpacity>
      ))}
      {profile?.can_manage_app === true && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Social"
          accessibilityState={{ selected: surface === 'social-lab' }}
          style={[styles.button, surface === 'social-lab' && styles.active]}
          onPress={() => setSurface('social-lab')}
        >
          <Text style={[styles.label, surface === 'social-lab' && styles.activeLabel]}>Social</Text>
        </TouchableOpacity>
      )}
    </View>
    <View style={styles.content}>
      {surface === 'founder-operator'
        ? <FounderOperatorPanel />
        : surface === 'operations'
          ? <DevControlRoomWorkspace authorizedUserId={userId} />
          : surface === 'fallbacks'
            ? <FallbackTelemetryPanel />
            : surface === 'guardian-reviews'
              ? <GuardianReviewsPanel />
              : surface === 'prompt-os'
                ? <PromptOsPanel />
                : surface === 'social-lab' && profile?.can_manage_app === true
                  ? <SocialProvisioningLabPanel authorizedUserId={userId} />
                  : <WorkerPanel />}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#080611' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: '#080611', padding: 24 },
  muted: { color: '#8f899e', fontSize: 12 },
  lock: { fontSize: 34 },
  lockTitle: { color: '#fff', fontSize: 20, fontWeight: '900' },
  primary: { backgroundColor: '#6d28d9', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 11 },
  primaryText: { color: '#fff', fontWeight: '900' },
  switcher: {
    position: 'absolute', zIndex: 20, right: 12, left: 12, top: 12,
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6,
    backgroundColor: '#0d0a15', borderRadius: 18, padding: 4,
    borderWidth: 1, borderColor: '#272238',
  },
  button: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999 },
  active: { backgroundColor: '#6d28d9' },
  label: { color: '#8f899e', fontWeight: '800', fontSize: 10 },
  activeLabel: { color: '#fff' },
  content: { flex: 1 },
});