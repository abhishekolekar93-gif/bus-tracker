import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  View,
  ActivityIndicator,
  StyleSheet,
  Platform,
  StatusBar as RNStatusBar,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { supabase } from './lib/supabase';
import api from './lib/api';
import LoginScreen from './screens/LoginScreen';
import StudentHomeScreen from './screens/StudentHomeScreen';

export default function App() {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authError, setAuthError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const restoreSession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (session?.user) {
          try {
            const res = await api.post('/auth/verify-student');
            const verifiedStudent = res.data?.student;
            if (!verifiedStudent) throw new Error('Student verification failed.');

            setUser(session.user);
            setProfile({
              full_name: verifiedStudent.full_name,
              email: verifiedStudent.official_email,
              student_id: verifiedStudent.student_id,
              role: 'student',
            });
          } catch (verifyErr) {
            await supabase.auth.signOut().catch(() => {});
            setAuthError(
              verifyErr.response?.data?.message ||
                verifyErr.message ||
                'Access denied.'
            );
          }
        }
      } catch (err) {
        console.error('Session restore error:', err);
      } finally {
        setLoading(false);
      }
    };

    restoreSession();
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
    setAuthError('');
  };

  return (
    <SafeAreaView
      style={[
        styles.safeArea,
        { backgroundColor: user ? '#1e3a8a' : '#eef6ff' },
      ]}
    >
      <StatusBar style={user ? 'light' : 'dark'} />
      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color="#2563eb" />
        </View>
      ) : user ? (
        <StudentHomeScreen
          user={user}
          profile={profile}
          onLogout={handleLogout}
        />
      ) : (
        <LoginScreen
          initialError={authError}
          onLoginSuccess={({ user: u, profile: p }) => {
            setAuthError('');
            setUser(u);
            setProfile(p);
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#eef6ff',
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight : 0,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
