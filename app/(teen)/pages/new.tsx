// app/(teen)/pages/new.tsx
// SE'KRET PAGES — New Entry Chooser
// 4 entry modes: Write It Out / Voice Bip / Video Bip / Photo Scrap

import React from 'react';
import {
  StyleSheet,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { ScrapbookBackdrop, SCRAPBOOK_PAGES_THEME } from '../../../components/pages/ScrapbookBackdrop';

const ENTRY_MODES = [
  {
    key: 'write',
    icon: '✏️',
    title: 'Write It Out',
    subtitle: 'private journal entry',
    accent: '#f08bc5',
    description: 'Type out what\'s on your mind. Your companion is listening.',
  },
  {
    key: 'voice',
    icon: '🎙️',
    title: 'Voice Bip',
    subtitle: '30–60 sec',
    accent: '#76a7ff',
    description: 'Sometimes it\'s easier to just say it out loud.',
  },
  {
    key: 'video',
    icon: '📹',
    title: 'Video Bip',
    subtitle: '30–60 sec',
    accent: '#9a8ee8',
    description: 'Record a moment. Let your face say what words can\'t.',
  },
  {
    key: 'scrap',
    icon: '🖼️',
    title: 'Photo Scrap',
    subtitle: 'image + caption',
    accent: '#8ed9e7',
    description: 'Add a photo to your pages. Caption it or leave it.',
  },
] as const;

type ModeKey = (typeof ENTRY_MODES)[number]['key'];

export default function NewEntryRoute() {
  async function handleSelect(key: ModeKey) {
    if (key === 'write') {
      router.replace({ pathname: '/(teen)/pages' as any, params: { compose: '1' } });
      return;
    }

    if (key === 'voice') {
      router.replace('/(teen)/voicebip' as any);
      return;
    }

    if (key === 'video') {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') return;
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Videos,
        videoMaxDuration: 60,
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        // Navigate to pages with video uri as param for pre-fill
        router.replace({
          pathname: '/(teen)/pages' as any,
          params: { preloadVideoUri: result.assets[0].uri },
        });
      }
      return;
    }

    if (key === 'scrap') {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        router.replace({
          pathname: '/(teen)/pages' as any,
          params: { preloadImageUri: result.assets[0].uri },
        });
      }
    }
  }

  return (
    <View style={s.root}>
      <ScrapbookBackdrop />

      <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
        {/* Header */}
        <View style={s.header}>
          <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
            <Text style={s.backBtnText}>‹</Text>
          </TouchableOpacity>
          <View style={s.headerText}>
            <Text style={s.kicker}>SE'KRET PAGES</Text>
            <Text style={s.title}>Make a Page ♡</Text>
            <Text style={s.subtitle}>your thoughts live here · choose your canvas</Text>
          </View>
        </View>

        {/* Mode cards */}
        <ScrollView contentContainerStyle={s.cardGrid} showsVerticalScrollIndicator={false}>
          {ENTRY_MODES.map(mode => (
            <TouchableOpacity
              key={mode.key}
              style={[s.modeCard, { borderColor: `${mode.accent}30` }]}
              onPress={() => handleSelect(mode.key)}
              activeOpacity={0.75}
            >
              <View style={[s.modeIconWrap, { backgroundColor: `${mode.accent}15` }]}>
                <Text style={s.modeIcon}>{mode.icon}</Text>
              </View>
              <Text style={[s.modeTitle, { color: mode.accent }]}>{mode.title}</Text>
              <Text style={s.modeSubtitle}>{mode.subtitle}</Text>
              <Text style={s.modeDesc}>{mode.description}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Footer affirmation */}
        <Text style={s.footer}>
          private by default · share only when you choose ♡
        </Text>
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#090711' },
  safe: { flex: 1 },

  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 20 },
  backBtn: { width: 46, height: 46, borderRadius: 23, borderColor: '#e4b8f988', borderWidth: 1, backgroundColor: 'rgba(42,22,61,0.65)', alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  backBtnText: { color: '#fff', fontSize: 22, lineHeight: 26 },
  headerText: { flex: 1 },
  kicker: { color: '#f0d4ff', fontSize: 10, fontWeight: '900', letterSpacing: 2 },
  title: { color: '#f3b0ed', fontSize: 31, fontFamily: SCRAPBOOK_PAGES_THEME.handwriting, fontWeight: '800', marginTop: 2, textShadowColor: '#b268ef99', textShadowRadius: 13 },
  subtitle: { color: '#ead4ef', fontSize: 13, marginTop: 4 },

  cardGrid: { flexGrow: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16, paddingBottom: 16 },

  modeCard: {
    width: '100%', minHeight: 116,
    backgroundColor: SCRAPBOOK_PAGES_THEME.glass,
    borderRadius: 23,
    borderWidth: 1,
    padding: 18,
    gap: 7,
    shadowColor: '#d88aff', shadowOpacity: 0.28, shadowRadius: 12,
  },
  modeIconWrap: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  modeIcon: { fontSize: 22 },
  modeTitle: { fontFamily: SCRAPBOOK_PAGES_THEME.handwriting, fontSize: 23, fontWeight: '900' },
  modeSubtitle: { color: '#7a6e83', fontSize: 10, fontWeight: '700' },
  modeDesc: { color: '#eadbed', fontSize: 13, lineHeight: 19 },

  footer: { color: '#edd5f3', fontSize: 12, textAlign: 'center', paddingVertical: 13 },
});
