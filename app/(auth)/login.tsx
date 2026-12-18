// app/(auth)/login.tsx
//
// Instagram-model login screen.
// ─ Wordmark-only logo (no icon box, no glow blobs)
// ─ Clean thin-border inputs, solid CTA, OR divider, Sign up switch
// ─ All Supabase auth logic, shake animation, and error handling preserved.

import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Animated,
  Pressable,
} from 'react-native';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useVerificationContext } from '@/context/VerificationContext';
import type { AccountSide } from '@/features/identity/accountProfile';
import {
  buildEmailConfirmationRedirectUrl,
  clearEmailConfirmationUrl,
  parseEmailConfirmationUrl,
} from '@/features/auth/emailConfirmation';
import { fetchPostAuthBootstrap } from '@/services/auth/postAuthBootstrap';
import { getSupabase } from '@/utils/supabase';
import { createConfirmationResend } from '@/features/auth/confirmationResend.mjs';

function authErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === 'string' ? message : '';
  }
  return '';
}

function isAuthTransportError(error: unknown): boolean {
  const message = authErrorMessage(error).toLowerCase();
  return (
    message.includes('failed to fetch')
    || message.includes('network request failed')
    || message.includes('load failed')
    || message.includes('request timeout')
    || message.includes('request timed out')
    || message.includes('context deadline exceeded')
    || message.includes('gateway timeout')
  );
}

function readableAuthError(error: unknown): string {
  if (isAuthTransportError(error)) {
    return 'Could not reach the account server. Check your connection and try again.';
  }
  const message = authErrorMessage(error);
  if (message) return message;
  return 'Something went wrong while signing in. Please try again.';
}

function normalizeSide(value: string | undefined): AccountSide | undefined {
  return value === 'parent' || value === 'teen' ? value : undefined;
}

function authRoute(
  path: '/(auth)/signup' | '/(auth)/login' | '/(auth)/forgot-password',
  side?: AccountSide,
): string {
  return side ? `${path}?side=${side}` : path;
}

export default function LoginScreen() {
  const params = useLocalSearchParams<{ passwordReset?: string; emailConfirmed?: string; side?: string }>();
  const passwordReset = params.passwordReset === '1';
  const emailConfirmed = params.emailConfirmed === '1';
  const preferredSide = normalizeSide(params.side);
  const { refreshVerification } = useVerificationContext();

  const [email, setEmail]         = useState('');
  const [password, setPassword]   = useState('');
  const [error, setError]         = useState('');
  const [loading, setLoading]     = useState(false);
  const [pwVisible, setPwVisible] = useState(false);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendFeedback, setResendFeedback] = useState('');
  const [resendWait, setResendWait] = useState(0);
  const [code, setCode] = useState('');
  const [codeFeedback, setCodeFeedback] = useState('');
  const resend = useRef(createConfirmationResend()).current;
  const resendBusyRef = useRef(false);

  useEffect(() => {
    if (resendWait <= 0) return;
    const timer = setTimeout(() => setResendWait(resend.remainingMs()), Math.min(resendWait, 1000));
    return () => clearTimeout(timer);
  }, [resendWait, resend]);

  const shakeAnim = useRef(new Animated.Value(0)).current;
  const confirmationHandled = useRef(false);

  function shakeCard() {
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue:  10, duration: 50,  useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -10, duration: 50,  useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue:   6, duration: 40,  useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue:  -6, duration: 40,  useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue:   0, duration: 30,  useNativeDriver: true }),
    ]).start();
  }

  useEffect(() => {
    if (!emailConfirmed || confirmationHandled.current) return;
    confirmationHandled.current = true;

    const sb = getSupabase();
    if (!sb) return;
    const supabase = sb;

    let active = true;
    let routed = false;

    async function restoreConfirmedSession(url: string | null) {
      if (!active || routed) return;

      try {
        if (Platform.OS !== 'web') {
          const parsed = parseEmailConfirmationUrl(url);
          if (parsed.kind === 'error') {
            setError(parsed.message);
            return;
          }

          if (parsed.kind === 'code') {
            const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(parsed.code);
            if (exchangeError) {
              setError('We could not finish confirming your email. You can sign in manually or request a new confirmation link.');
              return;
            }
          }
          if (parsed.kind === 'tokens') {
            const { error: sessionError } = await supabase.auth.setSession({
              access_token: parsed.accessToken,
              refresh_token: parsed.refreshToken,
            });
            if (sessionError) {
              setError('We could not finish confirming your email. You can sign in manually or request a new confirmation link.');
              return;
            }
          }
        }

        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!active || !session?.user || session.user.is_anonymous) return;

        const bootstrap = await fetchPostAuthBootstrap(preferredSide);
        await refreshVerification();
        if (!active || routed) return;

        routed = true;
        clearEmailConfirmationUrl();
        router.replace(bootstrap.nextRoute as never);
      } catch {
        if (active) {
          setError('We could not finish confirming your email. You can sign in manually or request a new confirmation link.');
        }
      }
    }

    const linkSubscription = Linking.addEventListener('url', ({ url }) => {
      void restoreConfirmedSession(url);
    });

    void (async () => {
      const initialUrl = Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.location.href
        : await Linking.getInitialURL();
      await restoreConfirmedSession(initialUrl);
    })();

    return () => {
      active = false;
      linkSubscription.remove();
    };
  }, [emailConfirmed, preferredSide, refreshVerification]);

  async function handleResendConfirmation() {
    if (loading || resendBusyRef.current) return;
    const sb = getSupabase();
    if (!sb) {
      setResendFeedback('We could not request another link right now. Please try again later.');
      return;
    }
    resendBusyRef.current = true;
    setResendBusy(true);
    setResendFeedback('');
    try {
      const result = await resend.request(email, (recipient) => sb.auth.resend({
        type: 'signup',
        email: recipient,
        options: { emailRedirectTo: buildEmailConfirmationRedirectUrl(preferredSide) },
      }));
      if (result === 'invalid') setResendFeedback('Enter a valid email address first.');
      else if (result === 'throttled') setResendFeedback('Please wait before requesting another confirmation link.');
      else if (result === 'accepted') setResendFeedback('Request accepted. If your account still needs confirmation, a link may arrive. Check spam too.');
      else setResendFeedback('We could not request another link right now. Please try again later.');
    } finally {
      setResendWait(resend.remainingMs());
      resendBusyRef.current = false;
      setResendBusy(false);
    }
  }

  async function handleSignIn() {
    if (resendBusyRef.current) return;
    setError('');
    setResendFeedback('');
    const e = email.trim();
    const p = password;
    if (!e || !p) {
      setError('Email and password are required.');
      shakeCard();
      return;
    }

    setLoading(true);
    const sb = getSupabase();
    if (!sb) {
      setError('Auth unavailable. Check the Supabase app configuration.');
      setLoading(false);
      return;
    }

    try {
      const { error: authErr } = await sb.auth.signInWithPassword({ email: e, password: p });
      if (authErr) {
        setError(readableAuthError(authErr));
        shakeCard();
        return;
      }
      const bootstrap = await fetchPostAuthBootstrap(preferredSide);
      await refreshVerification();
      router.replace(bootstrap.nextRoute as never);
    } catch (caught) {
      setError(readableAuthError(caught));
      shakeCard();
    } finally {
      setLoading(false);
    }
  }

  // Chief email-code parity: code login never enrolls (shouldCreateUser:false),
  // generic feedback, and the same post-auth bootstrap/confirmation gate as password.
  async function handleRequestCode() {
    if (loading) return;
    setError(''); setCodeFeedback('');
    const e = email.trim();
    if (!e) { setError('Enter your email first.'); shakeCard(); return; }
    const sb = getSupabase();
    if (!sb) { setError('Auth unavailable. Check the Supabase app configuration.'); return; }
    setLoading(true);
    try {
      await sb.auth.signInWithOtp({ email: e, options: { shouldCreateUser: false } });
    } catch {
      // Keep account existence and provider details out of both feedback and logs.
      if (__DEV__) console.warn('[auth] OTP request transport failed');
    } finally {
      setCodeFeedback('If this address has an account, a sign-in code may arrive. Check spam too.');
      setLoading(false);
    }
  }

  async function handleVerifyCode() {
    if (loading) return;
    setError(''); setCodeFeedback('');
    const e = email.trim();
    const token = code.trim();
    if (!e || !/^\d{6,10}$/.test(token)) { setError('Enter your email and sign-in code.'); shakeCard(); return; }
    const sb = getSupabase();
    if (!sb) { setError('Auth unavailable. Check the Supabase app configuration.'); return; }
    setLoading(true);
    try {
      const { data, error: authErr } = await sb.auth.verifyOtp({ email: e, token, type: 'email' });
      if (authErr || !data.session?.user || data.session.user.is_anonymous || !data.session.user.email_confirmed_at) {
        setCode('');
        setError('Sign-in code invalid or expired.');
        shakeCard();
        return;
      }
      setCode('');
      const bootstrap = await fetchPostAuthBootstrap(preferredSide);
      await refreshVerification();
      router.replace(bootstrap.nextRoute as never);
    } catch (caught) {
      setCode('');
      setError(readableAuthError(caught));
      shakeCard();
    } finally { setLoading(false); }
  }

  return (
    <KeyboardAvoidingView
      style={s.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Animated.View style={[s.card, { transform: [{ translateX: shakeAnim }] }]}>

        <View style={s.logoArea}>
          <Text style={s.wordmark}>Se'kret Bip</Text>
          <Text style={s.heart}>♡</Text>
        </View>

        <Text style={s.tagline}>{preferredSide === 'parent' ? 'Welcome back to Parent Space.' : 'Your space is waiting.'}</Text>

        {passwordReset ? (
          <View style={s.successBanner}>
            <Text style={s.successBannerText}>
              Password updated — sign in with your new password.
            </Text>
          </View>
        ) : null}

        <View style={[s.inputWrap, error && !email ? s.inputError : null]}>
          <TextInput
            style={s.input}
            placeholder="Email address"
            placeholderTextColor={MUTED}
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            value={email}
            editable={!loading && !resendBusy}
            onChangeText={t => { setEmail(t); setError(''); setResendFeedback(''); }}
            accessibilityLabel="Email"
          />
        </View>

        <View style={[s.inputWrap, { marginBottom: 6 }]}>
          <TextInput
            style={[s.input, { paddingRight: 52 }]}
            placeholder="Password"
            placeholderTextColor={MUTED}
            secureTextEntry={!pwVisible}
            autoComplete="current-password"
            textContentType="password"
            value={password}
            editable={!loading}
            onChangeText={t => { setPassword(t); setError(''); }}
            onSubmitEditing={handleSignIn}
            returnKeyType="go"
            accessibilityLabel="Password"
          />
          <Pressable
            style={s.eyeBtn}
            onPress={() => setPwVisible(v => !v)}
            accessibilityLabel={pwVisible ? 'Hide password' : 'Show password'}
          >
            <Text style={s.eyeText}>{pwVisible ? '🙈' : '👁'}</Text>
          </Pressable>
        </View>

        {error ? (
          <Text style={s.errorText} accessibilityRole="alert">{error}</Text>
        ) : null}

        <TouchableOpacity
          onPress={handleResendConfirmation}
          disabled={loading || resendBusy || resendWait > 0}
          accessibilityRole="button"
          accessibilityLabel="Resend confirmation email"
          accessibilityState={{ disabled: loading || resendBusy || resendWait > 0, busy: resendBusy }}
          style={s.resendRow}
        >
          <Text style={s.forgotText}>
            {resendBusy ? 'Requesting link…' : resendWait > 0 ? `Resend available in ${Math.ceil(resendWait / 1000)}s` : 'Resend confirmation email'}
          </Text>
        </TouchableOpacity>
        {resendFeedback ? <Text style={s.resendFeedback} accessibilityRole="alert">{resendFeedback}</Text> : null}

        <TouchableOpacity
          onPress={() => router.push(authRoute('/(auth)/forgot-password', preferredSide) as never)}
          style={s.forgotRow}
          accessibilityRole="link"
          accessibilityLabel="Forgot password"
        >
          <Text style={s.forgotText}>Forgot password?</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[s.btn, (loading || !email || !password) && s.btnDim]}
          onPress={handleSignIn}
          disabled={loading || resendBusy}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel="Log in"
        >
          {loading
            ? <ActivityIndicator color="#fff" size="small" />
            : <Text style={s.btnText}>Log in</Text>
          }
        </TouchableOpacity>


        <TouchableOpacity
          onPress={handleRequestCode}
          disabled={loading}
          accessibilityRole="button"
          accessibilityLabel="Email me a sign-in code"
          style={s.forgotRow}
        >
          <Text style={s.forgotText}>Email me a sign-in code</Text>
        </TouchableOpacity>
        {codeFeedback ? <Text style={s.resendFeedback} accessibilityRole="alert">{codeFeedback}</Text> : null}
        <View style={[s.inputWrap, { marginBottom: 6 }]}>
          <TextInput
            style={s.input}
            placeholder="Sign-in code"
            placeholderTextColor={MUTED}
            autoCapitalize="none"
            autoComplete="one-time-code"
            autoCorrect={false}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            value={code}
            editable={!loading}
            onChangeText={t => { setCode(t); setError(''); }}
            onSubmitEditing={handleVerifyCode}
            returnKeyType="go"
            accessibilityLabel="Sign-in code"
          />
        </View>
        <TouchableOpacity
          style={[s.btn, (loading || !email || !code) && s.btnDim]}
          onPress={handleVerifyCode}
          disabled={loading}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel="Verify sign-in code"
        >
          <Text style={s.btnText}>Verify code</Text>
        </TouchableOpacity>

        <View style={s.dividerRow}>
          <View style={s.dividerLine} />
          <Text style={s.dividerText}>OR</Text>
          <View style={s.dividerLine} />
        </View>

        <View style={s.switchRow}>
          <Text style={s.switchLabel}>Don't have an account?</Text>
          <TouchableOpacity
            onPress={() => router.push(authRoute('/(auth)/signup', preferredSide) as never)}
            accessibilityRole="link"
            accessibilityLabel="Sign up"
          >
            <Text style={s.switchCta}>{' '}Sign up.</Text>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

const PURPLE     = '#7c3aed';
const PURPLE_DIM = '#4c1d95';
const BG         = '#0a0a0a';
const BORDER     = '#2a2a35';
const TEXT       = '#f3f3f5';
const MUTED      = '#666';

const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 380,
    paddingHorizontal: 32,
    paddingTop: 52,
    paddingBottom: 32,
    alignItems: 'center',
  },
  logoArea: {
    alignItems: 'center',
    marginBottom: 28,
  },
  wordmark: {
    color: TEXT,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.5,
    lineHeight: 36,
  },
  heart: {
    color: PURPLE,
    fontSize: 18,
    marginTop: 2,
  },
  tagline: {
    color: MUTED,
    fontSize: 13,
    marginBottom: 28,
    letterSpacing: 0.2,
  },
  successBanner: {
    width: '100%',
    backgroundColor: '#12101a',
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 16,
  },
  successBannerText: {
    color: '#c4b5fd',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  inputWrap: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 10,
    backgroundColor: '#111118',
    marginBottom: 12,
    overflow: 'hidden',
  },
  inputError: { borderColor: '#ef4444' },
  input: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 14,
    color: TEXT,
    fontSize: 14,
  },
  eyeBtn: { paddingHorizontal: 14, paddingVertical: 14 },
  eyeText: { fontSize: 16 },
  errorText: {
    color: '#f87171',
    fontSize: 12,
    alignSelf: 'flex-start',
    marginBottom: 6,
    marginLeft: 2,
  },
  resendRow: { alignSelf: 'flex-start', paddingVertical: 10 },
  resendFeedback: { color: '#c4b5fd', fontSize: 12, alignSelf: 'flex-start', marginBottom: 8 },
  forgotRow: { alignSelf: 'flex-end', marginBottom: 20 },
  forgotText: { color: '#a78bfa', fontSize: 13, fontWeight: '600' },
  btn: {
    width: '100%',
    backgroundColor: PURPLE,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
    marginBottom: 20,
  },
  btnDim: { backgroundColor: PURPLE_DIM },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15, letterSpacing: 0.2 },
  dividerRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: BORDER },
  dividerText: {
    color: MUTED,
    fontSize: 11,
    fontWeight: '600',
    marginHorizontal: 12,
    letterSpacing: 1.2,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center' },
  switchLabel: { color: MUTED, fontSize: 14 },
  switchCta: { color: '#a78bfa', fontSize: 14, fontWeight: '700' },
});
