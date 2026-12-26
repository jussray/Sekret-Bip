import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import type { AccountSide } from '@/features/identity/accountProfile';
import { FRONT_DOOR_THEME } from '@/constants/frontDoorTheme';
import { FRONT_DOOR_MOTION } from '@/motion/frontDoorMotion';
import { CANON_FAMILY_POSTER_IMAGE } from '../constants/companionVisualCanon';
import { CanonCompanionShowcase } from '../components/companions/CanonCompanionShowcase';

const BIP_JR_HERO = require('../assets/images/parent-space-splash.png');
const TEEN_CUE_REST_OPACITY = 0.62;
const GRID_POSITIONS = ['20%', '40%', '60%', '80%'] as const;

export type WelcomeAudience = 'teen' | 'bip-jr';

type WebWelcomeScreenProps = {
  onEnter: (side: AccountSide) => void;
  variant?: AccountSide;
  audience?: WelcomeAudience;
  showSignIn?: boolean;
  allowAudienceSwitch?: boolean;
};

export function welcomeAudienceForAccountSide(side: AccountSide): WelcomeAudience {
  return side === 'parent' ? 'bip-jr' : 'teen';
}

export function accountSideForWelcomeAudience(audience: WelcomeAudience): AccountSide {
  return audience === 'bip-jr' ? 'parent' : 'teen';
}

function getPreviewAudience(defaultAudience: WelcomeAudience): WelcomeAudience {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return defaultAudience;

  const params = new URLSearchParams(window.location.search);
  const audienceOverride = params.get('bipDevAudience');
  if (audienceOverride === 'teen' || audienceOverride === 'bip-jr') {
    return audienceOverride;
  }

  const legacySideOverride = params.get('bipDevSide');
  if (legacySideOverride === 'teen' || legacySideOverride === 'parent') {
    return welcomeAudienceForAccountSide(legacySideOverride);
  }

  return defaultAudience;
}

function getInitialReducedMotionPreference(): boolean | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function WebWelcomeScreen({
  onEnter,
  variant = 'teen',
  audience,
  showSignIn = false,
  allowAudienceSwitch = true,
}: WebWelcomeScreenProps) {
  const { width, height } = useWindowDimensions();
  const [aboutOpen, setAboutOpen] = useState(false);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(getInitialReducedMotionPreference);
  const defaultAudience = audience ?? welcomeAudienceForAccountSide(variant);
  const [activeAudience, setActiveAudience] = useState<WelcomeAudience>(() =>
    getPreviewAudience(defaultAudience),
  );
  const [heroLoadedFor, setHeroLoadedFor] = useState<WelcomeAudience | null>(null);
  const motionEnabled = reduceMotion === false;
  const compact = width < 520;
  const shortViewport = compact && height < 700;
  const shellHeight = compact ? height : Math.min(height, 900);
  const entrySide = accountSideForWelcomeAudience(activeAudience);
  const isBipJr = activeAudience === 'bip-jr';
  // All teen viewport sizes now share the same approved family composition.
  const heroContract = isBipJr
    ? FRONT_DOOR_THEME.heroSafeArea.bipJr
    : FRONT_DOOR_THEME.heroSafeArea.teen;
  const heroHeight = !isBipJr
    ? compact
      ? Math.min(300, Math.max(216, (width - 12) / 1.5))
      : Math.min(620, (Math.min(width - 40, 1120) - 28) / 1.5)
    : shortViewport
      ? heroContract.shortHeight
      : compact
        ? heroContract.compactHeight
        : heroContract.desktopHeight;
  const worldPulse = useRef(new Animated.Value(0)).current;
  const heroDrift = useRef(new Animated.Value(0)).current;
  // A first paint at full opacity would flash before the reveal effect starts.
  const firstFrameReveal = motionEnabled ? 0 : 1;
  const audienceCopyReveal = useRef(new Animated.Value(firstFrameReveal)).current;
  const audienceHeroReveal = useRef(new Animated.Value(firstFrameReveal)).current;
  const audienceCuesReveal = useRef(new Animated.Value(firstFrameReveal)).current;

  useEffect(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const query = window.matchMedia('(prefers-reduced-motion: reduce)');
      const update = () => setReduceMotion(query.matches);
      update();
      query.addEventListener?.('change', update);
      return () => query.removeEventListener?.('change', update);
    }

    let mounted = true;

    AccessibilityInfo.isReduceMotionEnabled()
      .then(value => {
        if (mounted) setReduceMotion(value);
      })
      .catch(() => {
        if (mounted) setReduceMotion(true);
      });

    const subscription = AccessibilityInfo.addEventListener?.(
      'reduceMotionChanged',
      setReduceMotion,
    );

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (!motionEnabled) {
      worldPulse.stopAnimation();
      heroDrift.stopAnimation();
      worldPulse.setValue(FRONT_DOOR_MOTION.reducedPulseRestValue);
      heroDrift.setValue(0);
      return;
    }

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(worldPulse, {
          toValue: 1,
          duration: FRONT_DOOR_MOTION.pulseDurationMs,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(worldPulse, {
          toValue: 0,
          duration: FRONT_DOOR_MOTION.pulseDurationMs,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    const driftLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(heroDrift, {
          toValue: 1,
          duration: FRONT_DOOR_MOTION.driftDurationMs,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(heroDrift, {
          toValue: 0,
          duration: FRONT_DOOR_MOTION.driftDurationMs,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );

    pulseLoop.start();
    driftLoop.start();

    return () => {
      pulseLoop.stop();
      driftLoop.stop();
    };
  }, [heroDrift, motionEnabled, worldPulse]);

  // Reset before the first paint of each audience (not in a passive effect).
  // A slow image cannot be revealed until its current Image mount has finished loading.
  // Characters remain in their approved composite art; never redraw or cover Cloud.
  useLayoutEffect(() => {
    const values = [audienceCopyReveal, audienceHeroReveal, audienceCuesReveal];
    values.forEach(value => value.stopAnimation());

    if (!motionEnabled) {
      values.forEach(value => value.setValue(1));
      return;
    }

    values.forEach(value => value.setValue(0));
    const copyReveal = Animated.timing(audienceCopyReveal, {
      toValue: 1,
      duration: FRONT_DOOR_MOTION.audienceRevealDurationMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    copyReveal.start();
    return () => copyReveal.stop();
  }, [activeAudience, audienceCopyReveal, audienceHeroReveal, audienceCuesReveal, motionEnabled]);

  useEffect(() => {
    if (!motionEnabled || heroLoadedFor !== activeAudience) return;

    // Copy can reveal immediately; the image and subsequent cues wait for image load.
    const reveal = Animated.sequence([
      Animated.delay(FRONT_DOOR_MOTION.audienceRevealStaggerMs),
      Animated.stagger(FRONT_DOOR_MOTION.audienceRevealStaggerMs, [
        Animated.timing(audienceHeroReveal, {
          toValue: 1,
          duration: FRONT_DOOR_MOTION.audienceRevealDurationMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(audienceCuesReveal, {
          toValue: 1,
          duration: FRONT_DOOR_MOTION.audienceRevealDurationMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]);
    reveal.start();
    return () => reveal.stop();
  }, [activeAudience, audienceHeroReveal, audienceCuesReveal, heroLoadedFor, motionEnabled]);

  const audienceRevealStyle = (value: Animated.Value, restOpacity = 1) => ({
    opacity: motionEnabled
      ? value.interpolate({ inputRange: [0, 1], outputRange: [0, restOpacity] })
      : restOpacity,
    transform: [{
      translateY: motionEnabled
        ? value.interpolate({
            inputRange: [0, 1],
            outputRange: FRONT_DOOR_MOTION.audienceRevealTranslateY,
          })
        : 0,
    }],
  });

  const audienceHeroRevealStyle = {
    opacity: motionEnabled ? audienceHeroReveal : 1,
    transform: [{
      scale: motionEnabled
        ? audienceHeroReveal.interpolate({
            inputRange: [0, 1],
            outputRange: FRONT_DOOR_MOTION.audienceHeroScale,
          })
        : 1,
    }],
  };

  const ambientMotionStyle = motionEnabled
    ? {
        opacity: worldPulse.interpolate({
          inputRange: [0, 1],
          outputRange: FRONT_DOOR_MOTION.ambientOpacity,
        }),
        transform: [
          {
            scale: worldPulse.interpolate({
              inputRange: [0, 1],
              outputRange: FRONT_DOOR_MOTION.ambientScale,
            }),
          },
        ],
      }
    : {
        opacity: 0.84,
        transform: [{ scale: 1 }],
      };

  const heroMotionStyle = motionEnabled
    ? {
        transform: [
          {
            translateY: heroDrift.interpolate({
              inputRange: [0, 1],
              outputRange: FRONT_DOOR_MOTION.heroTranslateY,
            }),
          },
          {
            scale: worldPulse.interpolate({
              inputRange: [0, 1],
              outputRange: FRONT_DOOR_MOTION.heroScale,
            }),
          },
        ],
      }
    : {
        transform: [{ translateY: 0 }, { scale: 1 }],
      };

  const sparkMotionStyle = motionEnabled
    ? {
        opacity: worldPulse.interpolate({
          inputRange: [0, 1],
          outputRange: FRONT_DOOR_MOTION.sparkOpacity,
        }),
        transform: [
          {
            translateY: heroDrift.interpolate({
              inputRange: [0, 1],
              outputRange: FRONT_DOOR_MOTION.sparkTranslateY,
            }),
          },
          {
            rotate: worldPulse.interpolate({
              inputRange: [0, 1],
              outputRange: FRONT_DOOR_MOTION.sparkRotate,
            }),
          },
        ],
      }
    : {
        opacity: 0.86,
        transform: [{ translateY: 0 }, { rotate: '0deg' }],
      };

  const copy = isBipJr
    ? {
        eyebrow: 'YOUR FAMILY. YOUR SPACE.',
        title: 'A softer doorway for growing together.',
        lead: 'Bip Jr. + Family',
        subtitle: 'A calm family space for younger kids, with a grown-up beside them.',
        hero: BIP_JR_HERO,
        heroLabel: 'The Bip Jr family welcome artwork',
        cues: [
          { symbol: '☁', label: 'set up together' },
          { symbol: '♡', label: 'stay connected' },
          { symbol: '✦', label: 'room to grow' },
        ],
        cueLabel: 'Bip Jr world cues: set up together, stay connected, room to grow',
        note: 'Made for real family rhythms.',
        enterText: 'Enter with a grown-up',
        enterLabel: 'Bip Jr family welcome — continue to family setup',
        switchText: 'Looking for Teen space? →',
        switchLabel: "Switch to the Se'kret Bip Teen welcome",
        nextAudience: 'teen' as WelcomeAudience,
      }
    : {
        eyebrow: 'YOUR PEOPLE. YOUR PEACE.',
        title: 'Come on in.',
        lead: 'A safe little world where teens and parents can stay close—without losing their own space.',
        subtitle: 'stay awhile.',
        hero: CANON_FAMILY_POSTER_IMAGE,
        heroLabel: 'Approved unified Se’kret Bip family artwork',
        cues: [
          { symbol: '☾', label: 'start quiet' },
          { symbol: '♡', label: 'stay close' },
          { symbol: '✦', label: 'keep your space' },
        ],
        cueLabel: "Se'kret Bip world cues: start quiet, stay close, keep your space",
        note: 'MAKE IT YOURS.',
        enterText: 'Enter Se’kret Bip',
        enterLabel: "Se'kret Bip teen welcome — continue to age setup",
        switchText: 'Looking for Bip Jr. + Family? →',
        switchLabel: 'Switch to the Bip Jr and Family welcome',
        nextAudience: 'bip-jr' as WelcomeAudience,
      };

  const secondaryContent = (
    <>
          <View style={styles.topBar}>
            <Pressable
              testID="web-welcome-about"
              accessibilityRole="button"
              accessibilityLabel={aboutOpen ? "Close About Se'kret Bip" : "About Se'kret Bip"}
              accessibilityState={{ expanded: aboutOpen }}
              onPress={() => setAboutOpen(value => !value)}
              style={({ pressed }) => [styles.roundButton, pressed && styles.controlPressed]}
            >
              <Text style={styles.roundButtonText}>i</Text>
            </Pressable>

            <View
              accessible
              accessibilityLabel="Se'kret Bip"
              style={styles.brandLockup}
            >
              <LinearGradient
                colors={FRONT_DOOR_THEME.gradient.action}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.brandMark}
              >
                <Text style={styles.brandHeart}>♡</Text>
              </LinearGradient>
              <Text style={styles.wordmarkText}>SE’KRET BIP</Text>
            </View>

            <View
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              style={styles.sparkButton}
            >
              <Animated.Text style={[styles.decorativeSparkText, sparkMotionStyle]}>✦</Animated.Text>
            </View>
          </View>

          {aboutOpen && (
            <View
              testID="web-welcome-about-panel"
              accessible
              accessibilityLabel="Se'kret Bip has separate Teen and Bip Jr welcome experiences. Account setup controls what each person can access."
              style={styles.aboutPanel}
            >
              <Text style={styles.aboutTitle}>Two welcome worlds. One connected family.</Text>
              <Text style={styles.aboutBody}>
                Teen and Bip Jr use separate presentation paths. Account setup and age-appropriate permissions decide what each person can access.
              </Text>
            </View>
          )}

          <Animated.View
            testID="web-welcome-copy-reveal"
            style={[styles.copy, isBipJr && styles.copyBipJr, compact && !isBipJr && styles.copyTeenCompact, audienceRevealStyle(audienceCopyReveal)]}
          >
            <Text
              testID="web-welcome-eyebrow"
              style={[styles.eyebrow, isBipJr && styles.eyebrowBipJr]}
            >
              {copy.eyebrow}
            </Text>
            <Text style={[styles.title, isBipJr && styles.titleBipJr, compact && !isBipJr && styles.titleTeenCompact]}>{copy.title}</Text>
            <Text style={[styles.lead, isBipJr && styles.leadBipJr]}>{copy.lead}</Text>
            <Text style={[styles.subtitle, isBipJr && styles.subtitleBipJr]}>{copy.subtitle}</Text>
          </Animated.View>

    </>
  );

  return (
    <View style={[styles.page, Platform.OS === 'web' && { minHeight: height }]}>
      <Animated.View pointerEvents="none" style={[styles.ambientTop, ambientMotionStyle]} />
      <Animated.View pointerEvents="none" style={[styles.ambientBottom, ambientMotionStyle]} />

      <View
        pointerEvents="none"
        testID="web-welcome-living-world"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={styles.livingWorld}
      >
        <Animated.Text style={[styles.livingMoon, sparkMotionStyle]}>☾</Animated.Text>
        <Animated.Text style={[styles.livingStar, sparkMotionStyle]}>✦</Animated.Text>
        <Animated.Text style={[styles.livingCloud, sparkMotionStyle]}>☁</Animated.Text>
      </View>

      <View
        testID="web-welcome-shell"
        accessibilityLabel={isBipJr ? 'Bip Jr welcome' : "Se'kret Bip teen welcome"}
        style={[styles.shell, !isBipJr && styles.shellTeen, Platform.OS === 'web' ? { height: shellHeight } : { flex: 1 }, compact && styles.shellCompact]}
      >
        <View
          pointerEvents="none"
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={styles.gridLayer}
        >
          {GRID_POSITIONS.map(position => (
            <View key={`v-${position}`} style={[styles.gridLineVertical, { left: position }]} />
          ))}
          {GRID_POSITIONS.map(position => (
            <View key={`h-${position}`} style={[styles.gridLineHorizontal, { top: position }]} />
          ))}
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          style={styles.welcomeScroll}
          showsVerticalScrollIndicator
          bounces={false}
        >
          {isBipJr && secondaryContent}

          {isBipJr && (
          <View
            testID="web-welcome-hero-safe-area"
            style={{ paddingBottom: heroContract.bottomGap }}
          >
            <Animated.View testID="web-welcome-hero-reveal" style={audienceHeroRevealStyle}>
              <Animated.View
                testID="web-welcome-hero-motion"
                style={[
                  styles.heroWrap,
                  { height: heroHeight },
                  isBipJr && styles.heroWrapBipJr,
                  heroMotionStyle,
                ]}
              >
                <Animated.View style={[styles.heroGlow, ambientMotionStyle]} />
                <Image
                  key={activeAudience}
                  onLoadEnd={() => setHeroLoadedFor(activeAudience)}
                  testID={isBipJr ? 'web-welcome-hero-bip-jr' : 'web-welcome-hero-teen'}
                  source={copy.hero}
                  resizeMode="contain"
                  style={[styles.hero, isBipJr && styles.heroBipJr]}
                  accessibilityLabel={copy.heroLabel}
                />
              </Animated.View>
            </Animated.View>
          </View>
          )}

          {!isBipJr && (
            <CanonCompanionShowcase motionEnabled={motionEnabled} onContinue={() => onEnter(entrySide)} />
          )}

          {isBipJr && (
          <Animated.View
            testID="web-welcome-world-cues"
            accessible
            accessibilityLabel={copy.cueLabel}
            style={[
              styles.worldCues,
              !isBipJr && styles.worldCuesTeen,
              audienceRevealStyle(audienceCuesReveal, isBipJr ? 1 : TEEN_CUE_REST_OPACITY),
            ]}
          >
            {copy.cues.map(cue => (
              <View
                key={cue.label}
                accessible={false}
                importantForAccessibility="no-hide-descendants"
                style={styles.worldCue}
              >
                <Text style={styles.worldCueSymbol}>{cue.symbol}</Text>
                <Text style={styles.worldCueLabel}>{cue.label}</Text>
              </View>
            ))}
          </Animated.View>
          )}

          <Text style={[styles.handNote, !isBipJr && styles.handNoteTeen]}>{copy.note}</Text>

          {!isBipJr && secondaryContent}

          <Pressable
            testID="web-welcome-find-doorway"
            accessibilityRole="button"
            accessibilityLabel="Find your doorway helper"
            onPress={() => router.push('/find-family' as never)}
            style={({ pressed }) => [styles.findDoorwayButton, pressed && styles.controlPressed]}
          >
            <Text style={styles.findDoorwayText}>Not sure where to start? Find your doorway →</Text>
          </Pressable>
          {allowAudienceSwitch && (
          <Pressable
            testID="web-welcome-audience-switch"
            accessibilityRole="button"
            accessibilityLabel={copy.switchLabel}
            onPress={() => {
              setHeroLoadedFor(null);
              setActiveAudience(copy.nextAudience);
            }}
            style={({ pressed }) => [styles.audienceSwitch, pressed && styles.controlPressed]}
          >
            <Text style={styles.audienceSwitchText}>{copy.switchText}</Text>
          </Pressable>
          )}

          <Pressable
            testID="web-welcome-parent-side"
            accessibilityRole="link"
            accessibilityLabel="Open the independent Se’kret Bip Parent Side"
            onPress={() => { void Linking.openURL('https://parents.sekretbip.net/'); }}
            style={({ pressed }) => [styles.findDoorwayButton, pressed && styles.controlPressed]}
          >
            <Text style={styles.findDoorwayText}>Parents &amp; guardians: Open Parent Side →</Text>
          </Pressable>

          <Pressable
            testID="web-welcome-site-map"
            accessibilityRole="link"
            accessibilityLabel="Open the public Se'kret Bip site map"
            onPress={() => { void Linking.openURL('https://sekretbip.net/site-map/'); }}
            style={({ pressed }) => [styles.publicSiteMapLink, pressed && styles.controlPressed]}
          >
            <Text style={styles.publicSiteMapLinkText}>Public site map</Text>
          </Pressable>
        </ScrollView>
        {/* Outside the scrolling artwork so every audience can enter or sign in
            without hunting below the fold. This does not grant account access. */}
        <View testID="web-welcome-action-rail" style={styles.actionRail}>
          <Pressable
            testID="web-welcome-enter"
            accessibilityRole="button"
            accessibilityLabel={copy.enterLabel}
            onPress={() => onEnter(entrySide)}
          >
            {({ pressed }) => (
              <LinearGradient
                colors={isBipJr ? FRONT_DOOR_THEME.gradient.action : ['#FFE49B', '#F0A62B', '#FFD778']}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={[styles.enterButton, pressed && styles.enterPressed]}
              >
                <Text style={[styles.enterText, !isBipJr && styles.teenEnterText]}>{copy.enterText}{!isBipJr && '  →'}</Text>
              </LinearGradient>
            )}
          </Pressable>

          {showSignIn && (
            <Pressable
              testID="web-welcome-sign-in"
              accessibilityRole="button"
              accessibilityLabel="Sign in to your existing Se'kret Bip account"
              onPress={() => router.push(`/(auth)/login?side=${entrySide}` as never)}
              style={({ pressed }) => [styles.signInButton, pressed && styles.signInPressed]}
            >
              <Text style={styles.signInPrompt}>Already have an account?</Text>
              <Text style={[styles.signInText, !isBipJr && { color: '#FFD16B' }]}>Sign in</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const { color, RADIUS, SPACE, TYPE } = FRONT_DOOR_THEME;

const styles = StyleSheet.create({
  teenEnterText: { color: '#140D03', fontWeight: '900' },
  page: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: color.page,
  },
  ambientTop: {
    position: 'absolute',
    width: 520,
    height: 520,
    top: -220,
    right: -160,
    borderRadius: RADIUS.pill,
    backgroundColor: color.ambientViolet,
  },
  ambientBottom: {
    position: 'absolute',
    width: 460,
    height: 460,
    bottom: -210,
    left: -160,
    borderRadius: RADIUS.pill,
    backgroundColor: color.ambientPink,
  },
  livingWorld: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  livingMoon: {
    position: 'absolute',
    top: 96,
    right: 42,
    color: color.lilacLight,
    fontSize: 34,
    opacity: 0.36,
    textShadowColor: color.heroGlow,
    textShadowRadius: 18,
  },
  livingStar: {
    position: 'absolute',
    top: 188,
    left: 28,
    color: color.pinkLight,
    fontSize: 22,
    opacity: 0.48,
    textShadowColor: color.ambientPink,
    textShadowRadius: 16,
  },
  livingCloud: {
    position: 'absolute',
    bottom: 116,
    right: 34,
    color: color.textHigh,
    fontSize: 26,
    opacity: 0.2,
    textShadowColor: color.heroGlow,
    textShadowRadius: 18,
  },
  shell: {
    width: '100%',
    maxWidth: 430,
    maxHeight: 900,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: RADIUS.xxl + SPACE[2],
    backgroundColor: '#0D071E',
    boxShadow: FRONT_DOOR_THEME.shadow.shell as never,
  },
  shellTeen: {
    maxWidth: 1120,
    borderColor: 'rgba(232,187,98,0.38)',
    backgroundColor: '#080B1A',
  },
  copyTeenCompact: {
    paddingTop: 4,
    paddingBottom: 4,
  },
  titleTeenCompact: {
    fontSize: 35,
    lineHeight: 38,
    letterSpacing: -1.3,
    marginTop: 2,
  },
  shellCompact: {
    maxWidth: '100%',
    borderRadius: RADIUS.none,
    borderWidth: 0,
  },
  gridLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.22,
  },
  gridLineVertical: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(226,210,255,0.08)',
  },
  gridLineHorizontal: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(226,210,255,0.08)',
  },
  welcomeScroll: {
    flex: 1,
    minHeight: 0,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: SPACE[3],
  },
  actionRail: {
    flexShrink: 0,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingTop: SPACE[2],
    paddingBottom: SPACE[2],
    backgroundColor: '#100D24',
    borderTopWidth: 1,
    borderTopColor: color.border,
  },
  topBar: {
    minHeight: 78,
    paddingHorizontal: SPACE[5],
    paddingTop: SPACE[4],
    paddingBottom: SPACE[2],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandLockup: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE[2],
  },
  brandMark: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 6px 18px rgba(200,100,255,0.28)' as never,
  },
  brandHeart: {
    color: color.textHigh,
    fontSize: 19,
    lineHeight: 22,
    fontWeight: '900',
  },
  wordmarkText: {
    color: color.textHigh,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 3,
  },
  roundButton: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundButtonText: {
    color: color.textHigh,
    fontSize: TYPE.lg,
    fontWeight: '500',
    fontFamily: 'Georgia',
  },
  sparkButton: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlPressed: {
    opacity: 0.72,
  },
  decorativeSparkText: {
    color: color.pinkLight,
    fontSize: TYPE.lg,
  },
  aboutPanel: {
    marginHorizontal: SPACE[5],
    marginBottom: SPACE[2],
    paddingHorizontal: SPACE[4],
    paddingVertical: SPACE[3],
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surfaceRaised,
  },
  aboutTitle: {
    color: color.textHigh,
    fontSize: TYPE.sm,
    fontWeight: '800',
  },
  aboutBody: {
    color: color.textMid,
    fontSize: TYPE.xs,
    lineHeight: 17,
    marginTop: SPACE[1],
  },
  copy: {
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingTop: SPACE[2],
  },
  copyBipJr: {
    alignItems: 'flex-start',
    paddingHorizontal: SPACE[5],
  },
  eyebrow: {
    color: color.eyebrow,
    fontSize: 11,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: 2.3,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  eyebrowBipJr: {
    textAlign: 'left',
    letterSpacing: 1.1,
  },
  title: {
    color: color.textHigh,
    fontFamily: 'Georgia',
    fontSize: 52,
    lineHeight: 50,
    fontWeight: '400',
    letterSpacing: -2.2,
    marginTop: SPACE[2],
    maxWidth: 360,
    textAlign: 'center',
    textShadowColor: 'rgba(153,119,255,0.26)',
    textShadowRadius: 24,
  },
  titleBipJr: {
    fontFamily: undefined,
    fontSize: 36,
    lineHeight: 40,
    fontWeight: '900',
    letterSpacing: -1.2,
    textAlign: 'left',
  },
  lead: {
    color: color.textMid,
    fontSize: 15,
    lineHeight: 23,
    fontWeight: '400',
    maxWidth: 346,
    marginTop: SPACE[3],
    textAlign: 'center',
  },
  leadBipJr: {
    color: color.lilacLight,
    fontSize: TYPE.xl,
    lineHeight: 28,
    fontWeight: '800',
    marginTop: SPACE[1],
    textAlign: 'left',
  },
  subtitle: {
    color: color.lilacLight,
    fontSize: TYPE.sm,
    lineHeight: 20,
    fontWeight: '700',
    maxWidth: 350,
    marginTop: SPACE[2],
    textAlign: 'center',
  },
  subtitleBipJr: {
    color: color.textMid,
    fontSize: TYPE.base,
    lineHeight: 22,
    fontWeight: '400',
    textAlign: 'left',
  },
  heroWrap: {
    marginHorizontal: 0,
    marginTop: SPACE[1],
    overflow: 'hidden',
    justifyContent: 'flex-end',
    borderRadius: RADIUS.none,
    borderWidth: 0,
    backgroundColor: 'transparent',
  },
  heroWrapBipJr: {
    marginHorizontal: SPACE[5],
    marginTop: SPACE[4],
    borderRadius: RADIUS.xxl,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.shellRaised,
  },
  heroGlow: {
    position: 'absolute',
    width: 340,
    height: 340,
    left: '50%',
    top: 20,
    marginLeft: -170,
    borderRadius: RADIUS.pill,
    backgroundColor: color.heroGlow,
  },
  heroPlaceholder: {
    position: 'absolute',
    top: SPACE[1],
    left: 0,
    right: 0,
    width: '100%',
    opacity: 0.94,
  },
  hero: {
    width: '100%',
    height: '100%',
    alignSelf: 'center',
    transform: [{ translateX: 0 }],
  },
  heroBipJr: {
    width: '100%',
    transform: [{ translateX: 0 }],
    borderRadius: RADIUS.xxl,
  },
  worldCues: {
    marginHorizontal: SPACE[5],
    marginBottom: SPACE[2],
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE[2],
  },
  worldCuesTeen: {
    opacity: TEEN_CUE_REST_OPACITY,
    marginTop: -SPACE[2],
  },
  worldCue: {
    minHeight: 32,
    paddingHorizontal: SPACE[3],
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: 'rgba(255,255,255,0.035)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE[1],
  },
  worldCueSymbol: {
    color: color.pinkLight,
    fontSize: TYPE.sm,
  },
  worldCueLabel: {
    color: color.textMid,
    fontSize: TYPE.xs,
    fontWeight: '800',
  },
  handNote: {
    color: color.textMid,
    fontSize: TYPE.sm,
    fontStyle: 'italic',
    textAlign: 'center',
    marginBottom: SPACE[3],
    paddingHorizontal: SPACE[5],
  },
  handNoteTeen: {
    color: color.textLow,
    fontSize: 10,
    fontStyle: 'normal',
    fontWeight: '800',
    letterSpacing: 1.8,
    opacity: 0.72,
  },
  enterButton: {
    minHeight: 54,
    marginHorizontal: SPACE[5],
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: FRONT_DOOR_THEME.shadow.action as never,
  },
  enterPressed: {
    opacity: 0.84,
    transform: [{ scale: 0.99 }],
  },
  enterText: {
    color: color.textHigh,
    fontSize: TYPE.base,
    fontWeight: '900',
  },
  signInButton: {
    minHeight: 48,
    marginHorizontal: SPACE[5],
    marginTop: SPACE[2],
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surfaceSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACE[1],
  },
  signInPressed: {
    opacity: 0.7,
  },
  signInPrompt: {
    color: color.textLow,
    fontSize: TYPE.sm,
  },
  signInText: {
    color: color.lilacLight,
    fontSize: TYPE.sm,
    fontWeight: '900',
  },
  findDoorwayButton: {
    minHeight: 40,
    marginHorizontal: SPACE[5],
    marginTop: SPACE[2],
    alignItems: 'center',
    justifyContent: 'center',
  },
  findDoorwayText: {
    color: color.textMid,
    fontSize: TYPE.sm,
    fontWeight: '600',
  },
  audienceSwitch: {
    minHeight: 48,
    marginHorizontal: SPACE[5],
    marginTop: SPACE[2],
    alignItems: 'center',
    justifyContent: 'center',
  },
  audienceSwitchText: {
    color: color.textMid,
    fontSize: TYPE.sm,
    fontWeight: '700',
  },
  publicSiteMapLink: {
    minHeight: 36,
    marginHorizontal: SPACE[5],
    marginTop: SPACE[1],
    alignItems: 'center',
    justifyContent: 'center',
  },
  publicSiteMapLinkText: {
    color: color.textLow,
    fontSize: TYPE.sm,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});
