/**
 * Sign-in. With Supabase configured: email or phone one-time codes, and the
 * session (refreshed automatically) supplies the API token. Without it: the
 * API's development sign-in, for local work only.
 */

import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { api, setTokenSource } from './api';
import { SUPABASE_ANON_KEY, SUPABASE_URL, USE_SUPABASE } from './config';

const DEV_TOKEN_KEY = 'hardlaunch.dev-token';

export const supabase: SupabaseClient | null = USE_SUPABASE
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        storage: Platform.OS === 'web' ? undefined : AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

export type Channel = 'email' | 'phone';

interface AuthState {
  ready: boolean;
  signedIn: boolean;
  usesSupabase: boolean;
  sendCode: (channel: Channel, address: string) => Promise<void>;
  verifyCode: (channel: Channel, address: string, code: string) => Promise<void>;
  devSignIn: (subject: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [devToken, setDevToken] = useState<string | null>(null);

  useEffect(() => {
    if (supabase) {
      const client = supabase;
      setTokenSource(async () => (await client.auth.getSession()).data.session?.access_token ?? null);
      client.auth.getSession().then(({ data }) => {
        setSignedIn(Boolean(data.session));
        setReady(true);
      });
      const { data } = client.auth.onAuthStateChange((_event, session) => setSignedIn(Boolean(session)));
      // Refresh tokens only while the app is open, as Supabase recommends for React Native.
      const appState = AppState.addEventListener('change', (state) =>
        state === 'active' ? client.auth.startAutoRefresh() : client.auth.stopAutoRefresh());
      return () => {
        data.subscription.unsubscribe();
        appState.remove();
      };
    }
    AsyncStorage.getItem(DEV_TOKEN_KEY).then((token) => {
      setDevToken(token);
      setSignedIn(Boolean(token));
      setReady(true);
    });
  }, []);

  useEffect(() => {
    if (!supabase) setTokenSource(async () => devToken);
  }, [devToken]);

  const sendCode = useCallback(async (channel: Channel, address: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = channel === 'email'
      ? await supabase.auth.signInWithOtp({ email: address, options: { shouldCreateUser: true } })
      : await supabase.auth.signInWithOtp({ phone: address, options: { shouldCreateUser: true } });
    if (error) throw new Error(error.message);
  }, []);

  const verifyCode = useCallback(async (channel: Channel, address: string, code: string) => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { error } = channel === 'email'
      ? await supabase.auth.verifyOtp({ email: address, token: code, type: 'email' })
      : await supabase.auth.verifyOtp({ phone: address, token: code, type: 'sms' });
    if (error) throw new Error(error.message);
  }, []);

  const devSignIn = useCallback(async (subject: string) => {
    const { access_token } = await api.devToken(subject);
    await AsyncStorage.setItem(DEV_TOKEN_KEY, access_token);
    setTokenSource(async () => access_token);
    setDevToken(access_token);
    setSignedIn(true);
  }, []);

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    await AsyncStorage.removeItem(DEV_TOKEN_KEY);
    setDevToken(null);
    setSignedIn(false);
  }, []);

  const value = useMemo(() => ({ ready, signedIn, usesSupabase: USE_SUPABASE, sendCode, verifyCode, devSignIn, signOut }),
    [ready, signedIn, sendCode, verifyCode, devSignIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
