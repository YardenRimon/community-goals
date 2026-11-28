import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Compass,
  Database,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { Button, StatusBadge } from '@/components/ui';
import { useAuth } from '@/lib/authContext';
import type { SupabaseConnectionResult } from '@/lib/supabase';

export interface AppShellProps {
  connection: SupabaseConnectionResult;
  activeRoleLabel?: string;
  children: React.ReactNode;
}

export function AppShell({ connection, activeRoleLabel, children }: AppShellProps) {
  const { user, profile, signOut } = useAuth();

  const statusBadge = (() => {
    if (connection.status === 'connected') {
      return (
        <StatusBadge
          tone="success"
          icon={<CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
        >
          מחובר
        </StatusBadge>
      );
    }

    if (
      connection.status === 'schema_missing' ||
      connection.status === 'migration_0002_needed' ||
      connection.status === 'error'
    ) {
      return (
        <StatusBadge
          tone="warning"
          icon={<AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
        >
          {connection.status === 'migration_0002_needed'
            ? 'נדרש עדכון SQL'
            : connection.status === 'schema_missing'
              ? 'נדרשת הרצת SQL'
              : 'שגיאת חיבור'}
        </StatusBadge>
      );
    }

    return (
      <StatusBadge
        tone="neutral"
        icon={<Database className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />}
      >
        ממתין להגדרה
      </StatusBadge>
    );
  })();

  const roleBadgeLabel =
    activeRoleLabel ??
    (profile?.system_role === 'super_admin' ? 'מנהל מערכת' : undefined);

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      <header className="border-b border-[#E2E8F0] bg-[#FFFFFF] print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 text-[#0F172A] hover:opacity-90">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1D4ED8]">
              <Compass className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div>
              <div className="text-base font-semibold leading-tight text-[#0F172A]">
                יעדים קהילתיים
              </div>
              <div className="text-xs text-[#475569]">מרכז התהליכים והאירועים</div>
            </div>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {statusBadge}

            {user && profile ? (
              <div className="flex items-center gap-2 border-r border-[#E2E8F0] pr-2.5">
                <div className="text-sm font-medium text-[#0F172A]">
                  {profile.display_name_he}
                </div>
                {roleBadgeLabel ? (
                  <StatusBadge
                    tone={profile.system_role === 'super_admin' ? 'primary' : 'neutral'}
                    icon={
                      profile.system_role === 'super_admin' ? (
                        <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      ) : undefined
                    }
                  >
                    {roleBadgeLabel}
                  </StatusBadge>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void signOut();
                  }}
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>התנתק</span>
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-5 sm:px-6">{children}</main>
    </div>
  );
}
