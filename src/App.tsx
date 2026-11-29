import * as React from 'react';
import { DirectionProvider } from '@radix-ui/react-direction';
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { ConfirmNameModal } from '@/components/auth/ConfirmNameModal';
import { AppShell } from '@/components/layout/AppShell';
import { TooltipProvider } from '@/components/ui';
import { AuthProvider, useAuth } from '@/lib/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { consumeGoogleRedirect } from '@/lib/googleOAuth';
import { checkSupabaseConnection, type SupabaseConnectionResult } from '@/lib/supabase';
import { DashboardPage } from '@/pages/DashboardPage';
import { SignInPage } from '@/pages/SignInPage';
import { EmailSignInPage } from '@/pages/EmailSignInPage';
import { EventLobbyPage } from '@/pages/EventLobbyPage';
import { EventManagePage } from '@/pages/EventManagePage';
import { JoinPage } from '@/pages/JoinPage';
import { PrintQrPage } from '@/pages/PrintQrPage';
import { TableWorkspacePage } from '@/pages/TableWorkspacePage';

function AppLayout() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [googleError, setGoogleError] = React.useState(false);
  const [connection, setConnection] = React.useState<SupabaseConnectionResult>(() => ({
    status: isSupabaseConfigured ? 'connected' : 'unconfigured',
    message: isSupabaseConfigured
      ? 'בודק את החיבור למסד הנתונים...'
      : 'ממתין להגדרת פרטי החיבור של Supabase בקובץ .env.local',
  }));
  const [checkingConnection, setCheckingConnection] = React.useState(false);

  const runConnectionCheck = React.useCallback(async () => {
    setCheckingConnection(true);
    try {
      const result = await checkSupabaseConnection();
      setConnection(result);
    } finally {
      setCheckingConnection(false);
    }
  }, []);

  React.useEffect(() => {
    void runConnectionCheck();
  }, [runConnectionCheck]);

  React.useEffect(() => {
    if (loading) return;
    // Supabase consumes the session fragment before we restore the HashRouter route.
    const result = consumeGoogleRedirect(new URL(window.location.href));
    if (!result) return;
    window.history.replaceState(window.history.state, '', result.url);
    setGoogleError(!user);
    navigate(result.path, { replace: true, state: { returnedFromGoogle: true } });
  }, [loading, navigate, user]);

  return (
    <AppShell connection={connection}>
      {googleError && !user ? (
        <p role="alert" className="mx-auto mb-4 max-w-md rounded-lg border border-danger-border bg-danger-soft p-3 text-sm text-danger-ink">
          ההתחברות עם Google לא הושלמה. אפשר לנסות שוב או לקבל קוד במייל.
        </p>
      ) : null}
      <ConfirmNameModal />
      <Routes>
        <Route
          path="/"
          element={
            <DashboardPage
              connection={connection}
              checkingConnection={checkingConnection}
              onRecheckConnection={() => {
                void runConnectionCheck();
              }}
            />
          }
        />
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/email-sign-in" element={<EmailSignInPage />} />
        <Route path="/join" element={<JoinPage />} />
        <Route path="/events/:eventId/manage" element={<EventManagePage />} />
        <Route path="/events/:eventId/print-qr" element={<PrintQrPage />} />
        <Route path="/events/:eventId/lobby" element={<EventLobbyPage />} />
        <Route path="/tables/:tableId" element={<TableWorkspacePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export function App() {
  return (
    <DirectionProvider dir="rtl">
      <TooltipProvider delayDuration={250}>
        <AuthProvider>
          <HashRouter>
            <AppLayout />
          </HashRouter>
        </AuthProvider>
      </TooltipProvider>
    </DirectionProvider>
  );
}

export default App;
