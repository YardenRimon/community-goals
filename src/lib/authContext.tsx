import * as React from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getEnabledAuthProviders, supabase, type AuthProviders } from '@/lib/supabase';
import { prepareGoogleRedirect } from '@/lib/googleOAuth';
import { prepareEmailRedirect } from '@/lib/emailLink';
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
  providers: AuthProviders;
  isAnonymous: boolean;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<AuthActionResult>;
  signUpWithPassword: (
    email: string,
    password: string,
    displayNameHe: string,
  ) => Promise<AuthActionResult>;
  sendEmailOtp: (email: string, redirectHash?: string) => Promise<AuthActionResult>;
  verifyEmailOtp: (email: string, token: string) => Promise<AuthActionResult>;
  signInWithGoogle: (redirectHash?: string) => Promise<AuthActionResult>;
  signInQuickGuest: (displayNameHe: string) => Promise<AuthActionResult>;
  confirmDisplayNameHe: (displayNameHe: string) => Promise<AuthActionResult>;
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
  const [providers, setProviders] = React.useState<AuthProviders>({ google: false, anonymous: false });
  const [loading, setLoading] = React.useState<boolean>(true);

  React.useEffect(() => {
    const controller = new AbortController();
    void getEnabledAuthProviders(controller.signal)
      .then(setProviders)
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const loadProfileForUser = React.useCallback(async (userId: string) => {
    if (!supabase) return;
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    setProfile(data ?? null);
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
  }, [loadProfileForUser]);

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
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfileForUser]);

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

  const sendEmailOtp = React.useCallback(async (email: string, redirectHash?: string): Promise<AuthActionResult> => {
    if (!supabase) return { ok: false, error: 'חיבור Supabase אינו מוגדר.' };
    const base = `${window.location.origin}${import.meta.env.BASE_URL || '/community-goals/'}`;
    const redirectTo = prepareEmailRedirect(base, redirectHash);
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
      let redirectTo: string;
      try {
        redirectTo = prepareGoogleRedirect(base, redirectHash).href;
      } catch {
        return { ok: false, error: 'הדפדפן לא שמר את קישור ההצטרפות. אפשר להתחבר במייל או לפתוח את הקישור בדפדפן הרגיל.' };
      }
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, queryParams: { prompt: 'select_account' } },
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
        const disabled =
          error.code === 'anonymous_provider_disabled' ||
          error.message.toLowerCase().includes('anonymous sign-ins are disabled');
        return {
          ok: false,
          anonymousDisabled: disabled,
          error: translateAuthError(error.message),
        };
      }
      if (data.user) {
        const { error: profileError } = await supabase
          .from('profiles')
          .update({ display_name_he: cleanName, name_confirmed: true })
          .eq('id', data.user.id);
        if (profileError) {
          await refreshProfile();
          return { ok: false, error: 'הכניסה הצליחה. אשר את שמך כדי להשלים את ההצטרפות.' };
        }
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
      providers,
      isAnonymous,
      loading,
      refreshProfile,
      signInWithPassword,
      signUpWithPassword,
      sendEmailOtp,
      verifyEmailOtp,
      signInWithGoogle,
      signInQuickGuest,
      confirmDisplayNameHe,
      signOut,
    }),
    [
      session,
      user,
      profile,
      providers,
      isAnonymous,
      loading,
      refreshProfile,
      signInWithPassword,
      signUpWithPassword,
      sendEmailOtp,
      verifyEmailOtp,
      signInWithGoogle,
      signInQuickGuest,
      confirmDisplayNameHe,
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
