import * as React from 'react';
import { DirectionProvider } from '@radix-ui/react-direction';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ConfirmNameModal } from '@/components/auth/ConfirmNameModal';
import { AppShell } from '@/components/layout/AppShell';
import { TooltipProvider } from '@/components/ui';
import { AuthProvider } from '@/lib/authContext';
import { isSupabaseConfigured } from '@/lib/env';
import { checkSupabaseConnection, type SupabaseConnectionResult } from '@/lib/supabase';
import { DashboardPage } from '@/pages/DashboardPage';
import { EventLobbyPage } from '@/pages/EventLobbyPage';
import { EventManagePage } from '@/pages/EventManagePage';
import { JoinPage } from '@/pages/JoinPage';
import { PrintQrPage } from '@/pages/PrintQrPage';
import { TableWorkspacePage } from '@/pages/TableWorkspacePage';

function AppLayout() {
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

  return (
    <AppShell connection={connection}>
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
