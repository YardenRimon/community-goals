import * as React from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, LogOut, ShieldCheck } from 'lucide-react';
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

  const roleBadgeLabel =
    activeRoleLabel ??
    (profile?.system_role === 'super_admin' ? 'מנהל מערכת' : undefined);

  return (
    <div className="min-h-screen bg-page text-ink-primary">
      <header className="border-b border-blue-950 bg-[#172B4D] text-white print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 text-white hover:opacity-90">
            <img src={`${import.meta.env.BASE_URL}brand/mark.svg`} alt="" width={36} height={36} />
            <span className="text-base font-semibold text-white">יעדים קהילתיים</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {user && profile ? (
              <div className="flex items-center flex-wrap gap-2">
                <div className="break-words text-sm font-medium text-white">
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
                  variant="outline"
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

      <main className="mx-auto max-w-5xl px-4 py-5 sm:px-6">
        {connection.status !== 'connected' ? (
          <div role="status" className="mb-4 flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <AlertCircle className="size-5 shrink-0" aria-hidden="true" />
            יש קושי להתחבר למערכת כרגע. אפשר לרענן את העמוד ולנסות שוב.
          </div>
        ) : null}
        {children}
      </main>
      <footer className="mx-auto max-w-5xl px-4 pb-5 text-sm text-ink-secondary print:hidden sm:px-6">
        <nav aria-label="פרטי השירות" className="flex flex-wrap gap-x-5 gap-y-2">
          <a className="underline" href={`${import.meta.env.BASE_URL}privacy/`}>מדיניות פרטיות</a>
          <a className="underline" href={`${import.meta.env.BASE_URL}terms/`}>תנאי שימוש</a>
        </nav>
      </footer>
    </div>
  );
}
