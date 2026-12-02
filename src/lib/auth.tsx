import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, SupabaseClient, User } from '@supabase/supabase-js';
import { getSupabaseClient } from './supabase';

export interface SignUpResult {
  error: string | null;
  needsEmailConfirmation: boolean;
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  configured: boolean;
  recoveryMode: boolean;
  signInWithPassword: (email: string, password: string) => Promise<{ error: string | null }>;
  signUpWithPassword: (email: string, password: string, displayName?: string) => Promise<SignUpResult>;
  requestPasswordReset: (email: string) => Promise<{ error: string | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: string | null }>;
  clearRecoveryMode: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function originUrl(): string {
  return typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'http://localhost:5173';
}

function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('rate limit')) {
    return 'Too many emails were sent recently. Please wait a few minutes and try again.';
  }
  if (lower.includes('invalid login credentials') || lower.includes('invalid password')) {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address using the link sent to your inbox before signing in.';
  }
  if (lower.includes('user already registered')) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  return message;
}

/** Helper functions exported for unit testing */
export async function doSignIn(supabase: SupabaseClient, email: string, password: string): Promise<{ error: string | null }> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  return { error: error ? friendlyAuthError(error.message) : null };
}

export async function doSignUp(
  supabase: SupabaseClient,
  email: string,
  password: string,
  displayName?: string,
): Promise<SignUpResult> {
  const trimmedName = displayName?.trim();
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: trimmedName ? { full_name: trimmedName } : undefined,
      emailRedirectTo: originUrl(),
    },
  });
  if (error) {
    return { error: friendlyAuthError(error.message), needsEmailConfirmation: false };
  }
  return { error: null, needsEmailConfirmation: !data.session };
}

export async function doRequestPasswordReset(supabase: SupabaseClient, email: string): Promise<{ error: string | null }> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: `${originUrl()}/auth`,
  });
  return { error: error ? friendlyAuthError(error.message) : null };
}

export async function doUpdatePassword(supabase: SupabaseClient, newPassword: string): Promise<{ error: string | null }> {
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  return { error: error ? friendlyAuthError(error.message) : null };
}

export async function ensureUserProfile(supabase: SupabaseClient, user: User): Promise<void> {
  try {
    const fullName =
      typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
        ? user.user_metadata.full_name.trim()
        : null;
    await supabase.from('user_profiles').upsert(
      {
        id: user.id,
        email: user.email ?? null,
        full_name: fullName,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    );
  } catch {
    /* user_profiles table is optional until supabase/schema.sql is applied */
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    async function init() {
      const client = await getSupabaseClient();
      if (!active) return;

      if (!client) {
        setConfigured(false);
        setLoading(false);
        return;
      }

      setSupabase(client);
      setConfigured(true);

      const { data } = await client.auth.getSession();
      if (!active) return;
      setSession(data.session ?? null);
      if (data.session?.user) {
        void ensureUserProfile(client, data.session.user);
      }
      setLoading(false);

      const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => {
        if (!active) return;
        setSession(nextSession ?? null);
        if (nextSession?.user && (event === 'SIGNED_IN' || event === 'USER_UPDATED')) {
          void ensureUserProfile(client, nextSession.user);
        }
        if (event === 'PASSWORD_RECOVERY') {
          setRecoveryMode(true);
        }
      });

      unsubscribe = () => listener.subscription.unsubscribe();
    }

    void init();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const signInWithPassword = useCallback(
    async (email: string, password: string): Promise<{ error: string | null }> => {
      if (!supabase) return { error: 'Supabase is not configured yet.' };
      return doSignIn(supabase, email, password);
    },
    [supabase],
  );

  const signUpWithPassword = useCallback(
    async (email: string, password: string, displayName?: string): Promise<SignUpResult> => {
      if (!supabase) return { error: 'Supabase is not configured yet.', needsEmailConfirmation: false };
      return doSignUp(supabase, email, password, displayName);
    },
    [supabase],
  );

  const requestPasswordReset = useCallback(
    async (email: string): Promise<{ error: string | null }> => {
      if (!supabase) return { error: 'Supabase is not configured yet.' };
      return doRequestPasswordReset(supabase, email);
    },
    [supabase],
  );

  const updatePassword = useCallback(
    async (newPassword: string): Promise<{ error: string | null }> => {
      if (!supabase) return { error: 'Supabase is not configured yet.' };
      const result = await doUpdatePassword(supabase, newPassword);
      if (!result.error) setRecoveryMode(false);
      return result;
    },
    [supabase],
  );

  const clearRecoveryMode = useCallback(() => setRecoveryMode(false), []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    setRecoveryMode(false);
    await supabase.auth.signOut();
  }, [supabase]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      session,
      loading,
      configured,
      recoveryMode,
      signInWithPassword,
      signUpWithPassword,
      requestPasswordReset,
      updatePassword,
      clearRecoveryMode,
      signOut,
    }),
    [
      session,
      loading,
      configured,
      recoveryMode,
      signInWithPassword,
      signUpWithPassword,
      requestPasswordReset,
      updatePassword,
      clearRecoveryMode,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
