import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { makeRedirectUri } from 'expo-auth-session';
import { supabase } from '../lib/supabase';
import api from '../lib/api';

WebBrowser.maybeCompleteAuthSession();

function extractAuthParams(url) {
  const params = {};
  if (!url) return params;
  const [, queryAndHash] = url.split('?');
  const [queryPart, hashPartFromQuery] = (queryAndHash || '').split('#');
  const hashPart = hashPartFromQuery || url.split('#')[1] || '';

  [queryPart, hashPart].forEach((segment) => {
    if (!segment) return;
    segment.split('&').forEach((pair) => {
      const [k, v] = pair.split('=');
      if (k && v !== undefined) {
        params[decodeURIComponent(k)] = decodeURIComponent(v);
      }
    });
  });

  return params;
}

export default function LoginScreen({ onLoginSuccess, initialError = '' }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(initialError);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const verifyWithBackend = async (authUser) => {
    try {
      const res = await api.post('/auth/verify-student');
      const verifiedStudent = res.data?.student;
      if (!verifiedStudent) {
        throw new Error('Failed to verify student registration.');
      }

      onLoginSuccess({
        user: authUser,
        profile: {
          full_name: verifiedStudent.full_name,
          email: verifiedStudent.official_email,
          student_id: verifiedStudent.student_id,
          role: 'student',
        },
        student: verifiedStudent,
      });
    } catch (err) {
      await supabase.auth.signOut().catch(() => {});
      const msg =
        err.response?.data?.message ||
        err.message ||
        'College verification failed.';
      throw new Error(msg);
    }
  };

  const handleGoogleLogin = async () => {
    setError('');
    setGoogleLoading(true);

    try {
      const redirectTo = makeRedirectUri({ scheme: 'campusbusstudent' });

      const { data, error: oauthErr } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: {
            prompt: 'select_account',
          },
        },
      });

      if (oauthErr) throw oauthErr;
      if (!data?.url) throw new Error('Unable to start Google sign-in.');

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);

      if (result.type === 'cancel' || result.type === 'dismiss') {
        setError('Google sign-in was cancelled.');
        return;
      }

      if (result.type !== 'success' || !result.url) {
        throw new Error('Google authentication did not complete.');
      }

      const params = extractAuthParams(result.url);

      if (params.error_description || params.error) {
        throw new Error(params.error_description || params.error);
      }

      let sessionUser = null;

      if (params.code) {
        const { data: exchData, error: exchErr } =
          await supabase.auth.exchangeCodeForSession(params.code);
        if (exchErr) throw exchErr;
        sessionUser = exchData?.session?.user;
      } else if (params.access_token && params.refresh_token) {
        const { data: sessData, error: sessErr } = await supabase.auth.setSession({
          access_token: params.access_token,
          refresh_token: params.refresh_token,
        });
        if (sessErr) throw sessErr;
        sessionUser = sessData?.session?.user;
      } else {
        throw new Error('Authentication tokens missing from Google redirect.');
      }

      await verifyWithBackend(sessionUser);
    } catch (err) {
      setError(err.message || 'Google login failed. Please try again.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleEmailLogin = async () => {
    if (!email.trim() || !password) {
      setError('Please enter your official college email and password.');
      return;
    }

    setError('');
    setSubmitting(true);

    try {
      const { data, error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (authErr) throw authErr;
      await verifyWithBackend(data.user);
    } catch (err) {
      setError(err.message || 'Authentication failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const busy = submitting || googleLoading;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.bgSkyCircle} pointerEvents="none" />
      <View style={styles.bgMintCircle} pointerEvents="none" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={styles.logoBadge}>
            <Text style={styles.logoText}>CAMPUS</Text>
          </View>
          <View style={styles.modePill}>
            <Text style={styles.modePillText}>VERIFIED STUDENT ACCESS</Text>
          </View>
          <Text style={styles.title}>Student Login</Text>
          <Text style={styles.subtitle}>
            Sign in with your approved official college email to track live
            campus buses and stop ETAs.
          </Text>
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {/* Google OAuth Button */}
        <TouchableOpacity
          style={[styles.googleBtn, busy && styles.btnDisabled]}
          onPress={handleGoogleLogin}
          disabled={busy}
          activeOpacity={0.85}
        >
          {googleLoading ? (
            <ActivityIndicator color="#0f172a" size="small" />
          ) : (
            <Text style={styles.googleBtnText}>G  Continue with Google</Text>
          )}
        </TouchableOpacity>

        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>OR USE COLLEGE PASSWORD</Text>
          <View style={styles.dividerLine} />
        </View>

        <View style={styles.form}>
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Official College Email</Text>
            <TextInput
              style={styles.input}
              placeholder="student@college-domain.edu"
              placeholderTextColor="#64748b"
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Password</Text>
            <TextInput
              style={styles.input}
              placeholder="••••••••••••"
              placeholderTextColor="#64748b"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
          </View>

          <TouchableOpacity
            style={[styles.submitBtn, busy && styles.btnDisabled]}
            onPress={handleEmailLogin}
            disabled={busy}
            activeOpacity={0.85}
          >
            {submitting ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text style={styles.submitBtnText}>Sign In →</Text>
            )}
          </TouchableOpacity>
        </View>

        <Text style={styles.noteText}>
          Only pre-registered &amp; admin-approved college students can access
          this app. Contact college administration if your email is not listed.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#eef6ff' },
  bgSkyCircle: {
    position: 'absolute',
    top: -80,
    right: -70,
    width: 250,
    height: 250,
    borderRadius: 125,
    backgroundColor: 'rgba(37, 99, 235, 0.12)',
  },
  bgMintCircle: {
    position: 'absolute',
    bottom: -90,
    left: -70,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(14, 165, 233, 0.12)',
  },
  scrollContent: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  header: { alignItems: 'center', marginBottom: 24 },
  logoBadge: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: '#2563eb',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    shadowColor: '#2563eb',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: 6,
  },
  logoText: { color: '#fff', fontSize: 14, fontWeight: '800', letterSpacing: 1 },
  modePill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#dbeafe',
    borderWidth: 1,
    borderColor: '#93c5fd',
    marginBottom: 10,
  },
  modePillText: {
    color: '#1d4ed8',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  title: { fontSize: 28, fontWeight: '800', color: '#0f172a' },
  subtitle: {
    fontSize: 14,
    color: '#475569',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 20,
  },
  errorBox: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    marginBottom: 16,
  },
  errorText: { color: '#dc2626', fontSize: 13, fontWeight: '600' },
  googleBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    shadowColor: '#0f172a',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  googleBtnText: { color: '#0f172a', fontSize: 16, fontWeight: '700' },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 18,
    gap: 10,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: '#cbd5e1' },
  dividerText: { fontSize: 11, fontWeight: '700', color: '#64748b' },
  form: { gap: 14 },
  fieldGroup: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600', color: '#334155' },
  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: '#0f172a',
    fontSize: 15,
  },
  submitBtn: {
    backgroundColor: '#2563eb',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 6,
  },
  btnDisabled: { opacity: 0.7 },
  submitBtnText: { color: '#ffffff', fontSize: 16, fontWeight: '700' },
  noteText: {
    marginTop: 20,
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 18,
  },
});
