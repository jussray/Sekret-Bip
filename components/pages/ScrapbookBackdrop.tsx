import React from 'react';
import { ImageBackground, Platform, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

/**
 * The shared Pages / Voice Bip atmosphere. It is visual-only, contains no
 * private data and never receives touches; scrolling and controls stay native.
 * Existing room artwork remains separate from the UI layer.
 */
export function ScrapbookBackdrop() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <ImageBackground
        source={require('../../assets/images/bg-raylene-room-night.png')}
        resizeMode="cover"
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={['rgba(15,7,29,0.58)', 'rgba(35,15,51,0.72)', 'rgba(9,6,21,0.94)']}
        style={StyleSheet.absoluteFill}
      />
      <Text style={styles.moon}>✦      ☾      ✧</Text>
    </View>
  );
}

/** Shared typography/colors; keep critical labels as accessible real text. */
export const SCRAPBOOK_PAGES_THEME = {
  handwriting: Platform.select({
    ios: 'Noteworthy', android: 'casual',
    default: "'Caveat', 'Patrick Hand', 'Segoe Print', cursive",
  }),
  glass: 'rgba(45,25,63,0.68)',
  glassBorder: 'rgba(242,198,255,0.45)',
  pink: '#f3b0ed',
  paper: '#f4e5d7',
  violet: '#b774ee',
} as const;

const styles = StyleSheet.create({
  moon: { position: 'absolute', top: 14, right: 20, fontSize: 27, color: 'rgba(243,191,255,0.47)' },
});
