import * as React from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/types/database';

export type ProfileRow = Database['public']['Tables']['profiles']['Row'];

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  needsEmailConfirmation?: boolean;
  anonymousDisabled?: boolean;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  isAnonymous: boolean;
  hasSuperAdmin: boolean;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  refreshHasSuperAdmin: () => Promise<boolean>;
  signInWithPassword: (email: string, password: string) => Promise<AuthActionResult>;
  signUpWithPassword: (
    email: string,
    password: string,
    displayNameHe: string,
  ) => Promise<AuthActionResult>;
  sendEmailOtp: (email: string) => Promise<AuthActionResult>;
  verifyEmailOtp: (email: string, token: string) => Promise<AuthActionResult>;
  signInWithGoogle: (redirectHash?: string) => Promise<AuthActionResult>;
  signInQuickGuest: (displayNameHe: string) => Promise<AuthActionResult>;
  confirmDisplayNameHe: (displayNameHe: string) => Promise<AuthActionResult>;
  claimInitialSuperAdmin: () => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'כתובת האימייל או הסיסמה אינם נכונים.';
  }
  if (lower.includes('user already registered')) {
    return 'כתובת אימייל זו כבר רשומה במערכת. נסה להתחבר עם סיסמה או קוד למייל.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'נשלחו יותר מדי בקשות אימות בדקות האחרונות. המתן מעט או התחבר עם סיסמה.';
  }
  if (lower.includes('email not confirmed')) {
    return 'יש לאשר את כתובת האימייל דרך הקישור שנשלח אליך או להתחבר עם קוד חד-פעמי.';
  }
  if (lower.includes('anonymous sign-ins are disabled')) {
    return 'כניסת אורח מהירה כבויה כרגע בהגדרות השרת. ניתן להתחבר בקלות עם אימייל.';
  }
  if (lower.includes('token has expired') || lower.includes('otp_expired')) {
    return 'הקוד פג תוקף או שגוי. בקש קוד חדש.';
  }
  return message || 'אירעה שגיאה בהתחברות. נסה שוב.';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = React.useState<Session | null>(null);
  const [profile, setProfile] = React.useState<ProfileRow | null>(null);
  const [hasSuperAdmin, setHasSuperAdmin] = React.useState<boolean>(true);
  const [loading, setLoading] = React.useState<boolean>(true);

  const loadProfileForUser = React.useCallback(async (userId: string) => {
    if (!supabase) return;
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    setProfile(data ?? null);
  }, []);

  const refreshHasSuperAdmin = React.useCallback(async (): Promise<boolean> => {
    if (!supabase) return true;
    const { data, error } = await supabase.rpc('has_any_super_admin');
    if (error) {
      return true;
    }
    const exists = Boolean(data);
    setHasSuperAdmin(exists);
    return exists;
  }, []);

  const refreshProfile = React.useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    const currentSession = data.session ?? null;
    setSession(currentSession);
    if (currentSession?.user) {
      await loadProfileForUser(currentSession.user.id);
    } else {
      setProfile(null);
    }
    await refreshHasSuperAdmin();
  }, [loadProfileForUser, refreshHasSuperAdmin]);

  React.useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    async function init() {
      if (!supabase) return;
      const { data } = await supabase.auth.getSession();
      if (!mounted) return;
      const currentSession = data.session ?? null;
      setSession(currentSession);
      if (currentSession?.user) {
        await loadProfileForUser(currentSession.user.id);
      }
      await refreshHasSuperAdmin();
      if (mounted) {
        setLoading(false);
      }
    }

    void init();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
      if (nextSession?.user) {
        void loadProfileForUser(nextSession.user.id);
      } else {
        setProfile(null);
      }
      void refreshHasSuperAdmin();
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfileForUser, refreshHasSuperAdmin]);

  const user = session?.user ?? null;
  const isAnonymous = Boolean(user?.is_anonymous);

  const signInWithPassword = React.useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      if (!supabase) return { ok: false, error: 'חיבור Supabase אינו מוגדר.' };
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) return { ok: false, error: translateAuthError(error.message) };
      await refreshProfile();
      return { ok: true };
    },
    [refreshProfile],
  );

  const signUpWithPassword = React.useCallback(
    async (
      email: string,
      password: string,
      displayNameHe: string,
    ): Promise<AuthActionResult> => {
      if (!supabase) return { ok: false, error: 'חיבור Supabase אינו מוגדר.' };
      const cleanName = displayNameHe.trim();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: cleanName,
            name: cleanName,
          },
        },
      });
      if (error) return { ok: false, error: translateAuthError(error.message) };
      if (data.session && data.user) {
        await supabase
          .from('profiles')
          .update({ display_name_he: cleanName, name_confirmed: true })
          .eq('id', data.user.id);
        await refreshProfile();
        return { ok: true };
      }
      return { ok: true, needsEmailConfirmation: true };
    },
    [refreshProfile],
  );

  const sendEmailOtp = React.useCallback(async (email: string): Promise<AuthActionResult> => {
    if (!supabase) return { ok: false, error: 'חיבור Supabase אינו מוגדר.' };
    const redirectTo = `${window.location.origin}${import.meta.env.BASE_URL || '/community-goals/'}`;
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        shouldCreateUser: true,
        emailRedirectTo: redirectTo,
      },
    });
    if (error) return { ok: false, error: translateAuthError(error.message) };
    return { ok: true };
  }, []);

  const verifyEmailOtp = React.useCallback(
    async (email: string, token: string): Promise<AuthActionResult> => {
      if (!supabase) return { ok: false, error: 'חיבור Supabase אינו מוגדר.' };
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: token.trim(),
        type: 'email',
      });
      if (error) return { ok: false, error: translateAuthError(error.message) };
      await refreshProfile();
      return { ok: true };
    },
    [refreshProfile],
  );

  const signInWithGoogle = React.useCallback(
    async (redirectHash?: string): Promise<AuthActionResult> => {
      if (!supabase) return { ok: false, error: 'חיבור Supabase אינו מוגדר.' };
      const base = `${window.location.origin}${import.meta.env.BASE_URL || '/community-goals/'}`;
      const redirectTo = redirectHash ? `${base}${redirectHash}` : base;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) return { ok: false, error: translateAuthError(error.message) };
      return { ok: true };
    },
    [],
  );

  const signInQuickGuest = React.useCallback(
    async (displayNameHe: string): Promise<AuthActionResult> => {
      if (!supabase) return { ok: false, error: 'חיבור Supabase אינו מוגדר.' };
      const cleanName = displayNameHe.trim();
      if (!cleanName) return { ok: false, error: 'יש להזין שם מלא בעברית.' };

      const { data, error } = await supabase.auth.signInAnonymously({
        options: {
          data: { full_name: cleanName, name: cleanName },
        },
      });
      if (error) {
        const disabled = error.message.toLowerCase().includes('anonymous sign-ins are disabled');
        return {
          ok: false,
          anonymousDisabled: disabled,
          error: translateAuthError(error.message),
        };
      }
      if (data.user) {
        await supabase
          .from('profiles')
          .update({ display_name_he: cleanName, name_confirmed: true })
          .eq('id', data.user.id);
      }
      await refreshProfile();
      return { ok: true };
    },
    [refreshProfile],
  );

  const confirmDisplayNameHe = React.useCallback(
    async (displayNameHe: string): Promise<AuthActionResult> => {
      if (!supabase || !user) return { ok: false, error: 'לא זוהה משתמש מחובר.' };
      const cleanName = displayNameHe.trim();
      if (cleanName.length < 2) {
        return { ok: false, error: 'יש להזין שם מלא בן 2 תווים לפחות.' };
      }
      const { error } = await supabase
        .from('profiles')
        .update({ display_name_he: cleanName, name_confirmed: true })
        .eq('id', user.id);
      if (error) return { ok: false, error: error.message };
      await refreshProfile();
      return { ok: true };
    },
    [refreshProfile, user],
  );

  const claimInitialSuperAdmin = React.useCallback(async (): Promise<AuthActionResult> => {
    if (!supabase) return { ok: false, error: 'חיבור Supabase אינו מוגדר.' };
    const { error } = await supabase.rpc('claim_initial_super_admin');
    if (error) return { ok: false, error: error.message };
    await refreshProfile();
    return { ok: true };
  }, [refreshProfile]);

  const signOut = React.useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
  }, []);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      profile,
      isAnonymous,
      hasSuperAdmin,
      loading,
      refreshProfile,
      refreshHasSuperAdmin,
      signInWithPassword,
      signUpWithPassword,
      sendEmailOtp,
      verifyEmailOtp,
      signInWithGoogle,
      signInQuickGuest,
      confirmDisplayNameHe,
      claimInitialSuperAdmin,
      signOut,
    }),
    [
      session,
      user,
      profile,
      isAnonymous,
      hasSuperAdmin,
      loading,
      refreshProfile,
      refreshHasSuperAdmin,
      signInWithPassword,
      signUpWithPassword,
      sendEmailOtp,
      verifyEmailOtp,
      signInWithGoogle,
      signInQuickGuest,
      confirmDisplayNameHe,
      claimInitialSuperAdmin,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
