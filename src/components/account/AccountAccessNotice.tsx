import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

const COPY = {
  review: {
    title: 'Account review',
    message: 'If you were sent here while signing in, access to your workspace is paused while your account is reviewed.',
    next: 'For a status update, contact support. Please do not include passwords, recovery codes, or private entries.',
  },
  paused: {
    title: 'Account access paused',
    message: 'If you were sent here from your workspace, account access is paused. Your private content is not shown on this screen.',
    next: 'If you think this is a mistake, contact support to ask for a review. Do not include passwords or private entries.',
  },
} as const;

export function AccountAccessNotice({ mode }: { mode: keyof typeof COPY }) {
  const copy = COPY[mode];
  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.eyebrow}>SE’KRET BIP · ACCOUNT ACCESS</Text>
          <Text accessibilityRole="header" style={styles.title}>{copy.title}</Text>
          <Text style={styles.body}>{copy.message}</Text>
          <Text style={styles.body}>{copy.next}</Text>
          <Text selectable style={styles.contact}>support@sekretbip.net</Text>
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.replace('/(auth)/logout')}>
            <Text style={styles.action}>Sign out</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0d0820' },
  content: { flexGrow: 1, justifyContent: 'center', padding: 22 },
  card: {
    width: '100%', maxWidth: 560, alignSelf: 'center', gap: 16,
    borderWidth: 1, borderColor: '#5e4486', borderRadius: 22, padding: 22, backgroundColor: '#1b1330',
  },
  eyebrow: { color: '#d5baff', fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  title: { fontSize: 26, fontWeight: '800', color: '#fbf6ff' },
  body: { color: '#e0d5ef', fontSize: 16, lineHeight: 24 },
  contact: { color: '#dcc1ff', fontSize: 16, fontWeight: '700' },
  button: {
    minHeight: 48, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: '#aa82e8', borderRadius: 12, padding: 10,
  },
  action: { color: '#f6ebff', fontSize: 16, fontWeight: '700' },
});
