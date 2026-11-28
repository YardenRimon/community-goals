import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseEnv } from '@/lib/env';
import type { Database } from '@/types/database';
import migration0002Sql from '../../supabase/migrations/0002_four_roles_and_event_settings.sql?raw';

const env = getSupabaseEnv();

export const supabase: SupabaseClient<Database> | null = env.configured
  ? createClient<Database>(env.url, env.anonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export const MIGRATION_0002_SQL = migration0002Sql;

export interface AuthProviders {
  google: boolean;
  anonymous: boolean;
}

export async function getEnabledAuthProviders(signal: AbortSignal): Promise<AuthProviders> {
  if (!env.configured) return { google: false, anonymous: false };
  const response = await fetch(new URL('/auth/v1/settings', env.url), {
    headers: { apikey: env.anonKey },
    signal,
  });
  if (!response.ok) throw new Error('Could not load authentication settings');
  const { external } = await response.json();
  return {
    google: external?.google === true,
    anonymous: external?.anonymous_users === true,
  };
}

export interface SupabaseConnectionResult {
  status: 'unconfigured' | 'connected' | 'migration_0002_needed' | 'schema_missing' | 'error';
  message: string;
  latencyMs?: number;
}

function isMissingTableError(error: { code?: string; message?: string }): boolean {
  const msg = error.message ?? '';
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

export async function checkSupabaseConnection(): Promise<SupabaseConnectionResult> {
  if (!supabase) {
    return {
      status: 'unconfigured',
      message: 'ממתין להגדרת פרטי החיבור של Supabase בקובץ .env.local',
    };
  }

  const startedAt = performance.now();

  try {
    const { error: eventsError } = await supabase
      .from('events')
      .select('id', { head: true, count: 'exact' });

    if (eventsError) {
      const latencyMs = Math.round(performance.now() - startedAt);
      if (isMissingTableError(eventsError)) {
        return {
          status: 'schema_missing',
          message:
            'החיבור לפרויקט Supabase הצליח, אך טבלאות הבסיס (0001 ו-0002) טרם הורצו ב-SQL Editor.',
          latencyMs,
        };
      }

      return {
        status: 'error',
        message: 'לא הצלחנו לאמת את החיבור ל-Supabase. בדוק את הכתובת והמפתח הציבורי.',
        latencyMs,
      };
    }

    const { error: managersError } = await supabase
      .from('event_managers')
      .select('id', { head: true, count: 'exact' });

    const latencyMs = Math.round(performance.now() - startedAt);

    if (managersError && isMissingTableError(managersError)) {
      return {
        status: 'migration_0002_needed',
        message:
          'סכמת הבסיס פעילה, אך נדרשת הרצת עדכון 0002 להפעלת 4 רמות המשתמשים והגדרות האירוע.',
        latencyMs,
      };
    }

    if (managersError) {
      return {
        status: 'error',
        message: 'לא הצלחנו לאמת את הרשאות טבלאות הניהול מול Supabase.',
        latencyMs,
      };
    }

    return {
      status: 'connected',
      message: 'מחובר ל-Supabase ומסד הנתונים מוכן לכל 4 רמות המשתמשים',
      latencyMs,
    };
  } catch {
    return {
      status: 'error',
      message: 'שגיאת תקשורת בעת הבדיקה מול Supabase. בדוק את חיבור הרשת וכתובת הפרויקט.',
    };
  }
}
