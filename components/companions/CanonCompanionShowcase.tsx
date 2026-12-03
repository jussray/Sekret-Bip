import React, { useState } from 'react';
import { Image, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { FRONT_DOOR_FAMILY, type FamilyMemberId, type FrontDoorFamilyMember } from '../../constants/frontDoorFamilyCanon';

// Founder-approved unified artwork. Keep the original character masters intact.
// The asset contains only the illustrated family, not screenshot chrome or interface text.
const FAMILY_HERO = require('../../assets/images/family-hero-approved-20261203.jpg');
const ART_RATIO = 885 / 941;
const ART_LABEL = 'Approved unified Se’kret Bip family artwork: Suhana centered, Sy and Night facing outward in shhh poses, Mom and Dad above, four Bip Jr children in front, and blue-white Cloud.';

type Props = { motionEnabled: boolean; onContinue: () => void };
type Spot = readonly [number, number, number, number];
// x, y, width, height as fractions of the same approved composition.
// The transparent hit areas retain the existing introductions without visible cards or labels.
const SPOTS: Record<FamilyMemberId, Spot> = {
  dad: [0.28, 0.02, 0.22, 0.24],
  mom: [0.51, 0.02, 0.23, 0.24],
  cloud: [0.76, 0.02, 0.22, 0.20],
  sy: [0.02, 0.28, 0.27, 0.29],
  suhana: [0.31, 0.28, 0.38, 0.29],
  night: [0.71, 0.28, 0.27, 0.29],
  'bip-jr-1': [0.02, 0.60, 0.23, 0.32],
  'bip-jr-2': [0.26, 0.60, 0.23, 0.32],
  'bip-jr-3': [0.51, 0.60, 0.23, 0.32],
  'bip-jr-4': [0.75, 0.60, 0.23, 0.32],
};

export function CanonCompanionShowcase({ onContinue }: Props) {
  const [selected, setSelected] = useState<FrontDoorFamilyMember | null>(null);
  const [focused, setFocused] = useState<FamilyMemberId | null>(null);
  const [failed, setFailed] = useState(false);
  const { width } = useWindowDimensions();
  const compact = width < 520;
  const stageWidth = Math.min(Math.max(width - (compact ? 0 : 48), 1), 880);
  const stageHeight = Math.round(stageWidth * ART_RATIO);

  return (
    <View testID="canon-companion-showcase" style={styles.root}>
      <View style={styles.headingWrap}>
        <Text accessibilityRole="header" style={[styles.heading, compact && styles.headingCompact]}>
          <Text style={styles.gold}>Your </Text>Se’kret Bip Family
        </Text>
        <Text style={styles.subheading}>A place for every voice, every story ✦</Text>
      </View>
      <View testID="family-composition" accessible={false} style={[styles.stage, { width: stageWidth, height: stageHeight }]}>
        <Image
          testID="web-welcome-hero-teen"
          accessibilityRole="image"
          accessibilityLabel={ART_LABEL}
          source={FAMILY_HERO}
          resizeMode="contain"
          fadeDuration={0}
          onError={() => setFailed(true)}
          onLoad={() => setFailed(false)}
          // Reserve the final image dimensions on the first frame; Metro's
          // intrinsic asset size must never override the stage dimensions.
          style={[styles.artwork, { width: stageWidth, height: stageHeight }]}
        />
        {failed && (
          <View testID="family-art-load-error" style={styles.error}>
            <Text style={styles.subheading}>Family artwork could not load. You can still enter.</Text>
          </View>
        )}
        {FRONT_DOOR_FAMILY.map(member => {
          const [x, y, w, h] = SPOTS[member.id];
          return (
            <Pressable
              key={member.id}
              testID={`family-member-${member.id}`}
              accessibilityRole="button"
              accessibilityLabel={`Meet ${member.name}, ${member.role}`}
              accessibilityState={{ selected: selected?.id === member.id }}
              onPress={() => setSelected(member)}
              onFocus={() => setFocused(member.id)}
              onBlur={() => setFocused(null)}
              style={({ pressed }) => [
                styles.hotspot,
                { left: x * stageWidth, top: y * stageHeight, width: w * stageWidth, height: h * stageHeight },
                (focused === member.id || pressed) && styles.focused,
              ]}
            />
          );
        })}
      </View>
      {selected && (
        <View testID="canon-companion-detail" style={styles.detail}>
          <View style={styles.detailText}>
            <Text style={styles.detailTitle}>{selected.name} · {selected.role}</Text>
            <Text style={styles.detailNote}>Part of your Se’kret Bip family</Text>
          </View>
          <Pressable testID="canon-companion-continue" accessibilityRole="button" accessibilityLabel="Continue to Se'kret Bip account setup" onPress={onContinue} style={styles.close}>
            <Text style={styles.closeText}>Enter →</Text>
          </Pressable>
          <Pressable accessibilityRole="button" testID="canon-companion-close" accessibilityLabel="Close family introduction" onPress={() => setSelected(null)} style={styles.close}>
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: '100%', alignItems: 'center', paddingTop: 18 },
  headingWrap: { alignItems: 'center', paddingHorizontal: 12, marginBottom: 8 },
  heading: { color: '#FFF8EC', fontFamily: Platform.select({ android: 'serif', default: 'Georgia' }), fontSize: 42, textAlign: 'center', fontWeight: '700' },
  headingCompact: { fontSize: 27 },
  gold: { color: '#FFD16B', fontStyle: 'italic' },
  subheading: { color: '#FFF3D9', fontSize: 13, textAlign: 'center', marginTop: 5 },
  stage: { position: 'relative', overflow: 'hidden', alignSelf: 'center', backgroundColor: '#080B1A' },
  artwork: { position: 'absolute', top: 0, left: 0 },
  hotspot: { position: 'absolute', borderWidth: 2, borderColor: 'transparent', borderRadius: 16 },
  focused: { borderColor: '#FFD16B' },
  error: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: '#080B1A' },
  detail: { width: '94%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', padding: 12, gap: 8, marginVertical: 10, borderColor: '#E8BB62', borderWidth: 1, borderRadius: 14, backgroundColor: '#15152D' },
  detailText: { flex: 1, minWidth: 130 },
  detailTitle: { color: '#FFE6BE', fontSize: 16, fontWeight: '700' },
  detailNote: { color: '#EBD5F7', fontSize: 12, marginTop: 2 },
  close: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#3D285D' },
  closeText: { color: '#FFFFFF', fontWeight: '700' },
});
