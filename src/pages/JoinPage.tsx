import * as React from 'react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, QrCode, UserCheck } from 'lucide-react';
import { AuthCard } from '@/components/auth/AuthCard';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  StatusBadge,
} from '@/components/ui';
import { useAuth } from '@/lib/authContext';
import { supabase } from '@/lib/supabase';
import type { AccessTargetType } from '@/types/database';

interface JoinPreview {
  target_type: AccessTargetType;
  event_id: string;
  event_title: string;
  event_status: string;
  allow_quick_join: boolean;
  table_id: string | null;
  table_number: number | null;
  table_name: string | null;
}

const TARGET_ROLE_LABELS: Record<AccessTargetType, string> = {
  event_lobby: 'משתתף באירוע (המתנה לשיבוץ לשולחן)',
  event_manager: 'מנהל אירוע',
  table_participant: 'משתתף בשולחן',
  table_facilitator: 'מנחה שולחן',
};

export function JoinPage() {
  const [searchParams] = useSearchParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const { user, profile, providers, isAnonymous, loading: authLoading, signInQuickGuest } = useAuth();

  const tokenParam = searchParams.get('token');
  const codeParam = searchParams.get('code');

  const [preview, setPreview] = React.useState<JoinPreview | null>(null);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = React.useState(true);

  const [guestName, setGuestName] = React.useState('');
  const [authTab, setAuthTab] = React.useState<'quick' | 'account'>(state?.returnedFromGoogle ? 'account' : 'quick');
  const [joining, setJoining] = React.useState(false);
  const [joinError, setJoinError] = React.useState<string | null>(null);
  const [guestError, setGuestError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    async function loadPreview() {
      if (!supabase) {
        setPreviewError('חיבור השרת אינו מוגדר.');
        setLoadingPreview(false);
        return;
      }
      if (!tokenParam && !codeParam) {
        setPreviewError('קישור ההצטרפות חסר קוד או מזהה גישה.');
        setLoadingPreview(false);
        return;
      }
      const { data, error } = await supabase.rpc('preview_join_target', {
        p_code: codeParam,
        p_token: tokenParam,
      });
      if (!active) return;
      if (error || !data || data.length === 0) {
        setPreviewError(error?.message ?? 'קוד או קישור ההצטרפות אינם תקפים.');
      } else {
        setPreview(data[0]);
      }
      setLoadingPreview(false);
    }
    void loadPreview();
    return () => {
      active = false;
    };
  }, [codeParam, tokenParam]);

  const completeJoin = React.useCallback(async () => {
    if (!supabase || !preview) return;
    setJoining(true);
    setJoinError(null);
    try {
      const { data, error } = await supabase.rpc('join_with_access', {
        p_code: codeParam,
        p_token: tokenParam,
      });
      if (error || !data || data.length === 0) {
        setJoinError(error?.message ?? 'לא הצלחנו לשייך אותך ליעד.');
        return;
      }
      const res = data[0];
      if (res.target_type === 'event_manager') {
        navigate(`/events/${res.event_id}/manage`, { replace: true });
      } else if (res.table_id) {
        navigate(`/tables/${res.table_id}`, { replace: true });
      } else {
        navigate(`/events/${res.event_id}/lobby`, { replace: true });
      }
    } finally {
      setJoining(false);
    }
  }, [codeParam, navigate, preview, tokenParam]);

  // שיוך אוטומטי אם המשתמש כבר מחובר ואימת את שמו בעברית
  React.useEffect(() => {
    if (!authLoading && user && profile?.name_confirmed && preview && !joining && !joinError) {
      if (isAnonymous && (!preview.allow_quick_join || preview.target_type === 'event_manager' || preview.target_type === 'table_facilitator')) {
        setJoinError('יש להתנתק מחשבון האורח ולהתחבר עם אימייל או Google כדי להשתמש בקישור הזה.');
        return;
      }
      void completeJoin();
    }
  }, [authLoading, completeJoin, isAnonymous, joinError, joining, preview, profile?.name_confirmed, user]);

  async function handleQuickGuestSubmit(event: React.FormEvent) {
    event.preventDefault();
    setGuestError(null);
    setJoining(true);
    try {
      const res = await signInQuickGuest(guestName);
      if (!res.ok) {
        setGuestError(res.error ?? 'לא ניתן להשלים כניסה מהירה.');
        if (res.anonymousDisabled) {
          setAuthTab('account');
        }
      }
    } finally {
      setJoining(false);
    }
  }

  if (loadingPreview || authLoading) {
    return (
      <Card className="mx-auto max-w-md">
        <CardContent className="p-6 text-center text-sm text-ink-secondary">
          מאמת פרטי הצטרפות לאירוע...
        </CardContent>
      </Card>
    );
  }

  if (previewError || !preview) {
    return (
      <Card className="mx-auto max-w-md">
        <CardHeader>
          <CardTitle>קישור הצטרפות אינו זמין</CardTitle>
          <CardDescription>{previewError}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => navigate('/')}>
            חזרה למסך הראשי
          </Button>
        </CardContent>
      </Card>
    );
  }

  const quickJoinAllowed =
    providers.anonymous &&
    preview.event_status === 'active' &&
    preview.allow_quick_join &&
    (preview.target_type === 'table_participant' || preview.target_type === 'event_lobby');

  const redirectHash = `#/join?${tokenParam ? `token=${encodeURIComponent(tokenParam)}` : `code=${encodeURIComponent(codeParam ?? '')}`}`;

  return (
    <div className="mx-auto max-w-md space-y-4">
      <Breadcrumbs items={[
        { label: preview.event_title },
        ...(preview.table_name ? [{ label: preview.table_name }] : []),
        { label: 'הצטרפות' },
      ]} />
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-action-primary" strokeWidth={1.75} aria-hidden="true" />
              <CardTitle>{preview.event_title}</CardTitle>
            </div>
            <StatusBadge tone="primary">{TARGET_ROLE_LABELS[preview.target_type]}</StatusBadge>
          </div>
          <CardDescription>
            {preview.table_name
              ? `השולחן שלך: ${preview.table_name}`
              : 'הצטרפות לאירוע'}
          </CardDescription>
        </CardHeader>
        {user && profile?.name_confirmed ? (
          <CardContent className="space-y-3">
            {joinError ? (
              <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">
                {joinError}
              </div>
            ) : (
              <p className="text-sm text-ink-secondary">
                משייך את {profile.display_name_he} ומעביר אותך כעת...
              </p>
            )}
            <Button
              className="w-full"
              loading={joining}
              onClick={() => {
                void completeJoin();
              }}
            >
              <span>המשך כעת</span>
              <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </CardContent>
        ) : null}
      </Card>

      {!user ? (
        <div className="space-y-3">
          {quickJoinAllowed ? (
            <div className="grid grid-cols-2 rounded-xl border border-border-subtle bg-surface p-1">
              <button
                type="button"
                onClick={() => setAuthTab('quick')}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                  authTab === 'quick'
                    ? 'bg-action-primary text-on-canopy'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                כניסה מהירה עם שם
              </button>
              <button
                type="button"
                onClick={() => setAuthTab('account')}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
                  authTab === 'account'
                    ? 'bg-action-primary text-on-canopy'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {providers.google ? 'אימייל / Google' : 'התחברות במייל'}
              </button>
            </div>
          ) : null}

          {quickJoinAllowed && authTab === 'quick' ? (
            <Card>
              <CardHeader>
                <CardTitle>הקלד את שמך המלא להצטרפות מיידית</CardTitle>
                <CardDescription>
                  השם יישמר ויוצג לחברי השולחן לצד היעדים וההצבעות שלך.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleQuickGuestSubmit} className="space-y-3">
                  <Input
                    label="שם מלא בעברית"
                    autoComplete="name"
                    required
                    minLength={2}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="למשל: יעל שפירא"
                    autoFocus
                  />
                  {guestError ? (
                    <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">
                      {guestError}
                    </div>
                  ) : null}
                  <Button
                    type="submit"
                    className="w-full"
                    loading={joining}
                    disabled={guestName.trim().length < 2}
                  >
                    <UserCheck className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                    <span>{preview.table_id ? 'הצטרף לשולחן' : 'הצטרף לאירוע'}</span>
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : (
            <AuthCard
              title="התחברות והצטרפות"
              description={
                preview.target_type === 'event_manager' || preview.target_type === 'table_facilitator'
                  ? 'תפקידי ניהול והנחיה מחייבים חשבון מזוהה לשמירת הרשאות לאורך זמן.'
                  : 'התחבר כדי להצטרף לאירוע ולשמור את היעדים שלך בחשבונך.'
              }
              redirectHash={redirectHash}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}
