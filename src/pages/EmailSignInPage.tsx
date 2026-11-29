import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui';
import { useAuth } from '@/lib/authContext';
import { readEmailLink } from '@/lib/emailLink';
import { supabase } from '@/lib/supabase';

export function EmailSignInPage() {
  const { search } = useLocation();
  const navigate = useNavigate();
  const { refreshProfile } = useAuth();
  const { tokenHash, nextPath } = readEmailLink(search);
  const currentRequest = React.useRef<{ token: string; result: Promise<boolean> } | null>(null);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (!tokenHash || !supabase) return;

    // Keep sign-in credentials out of the browser's visible history while verifying.
    const cleanUrl = new URL(window.location.href);
    const params = new URLSearchParams(search);
    params.delete('email_token');
    cleanUrl.hash = '/email-sign-in?' + params.toString();
    window.history.replaceState(window.history.state, '', cleanUrl);

    if (currentRequest.current?.token !== tokenHash) {
      setFailed(false);
      currentRequest.current = {
        token: tokenHash,
        result: supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'email' })
          .then(({ data, error }) => !error && Boolean(data.session), () => false),
      };
    }

    let active = true;
    void currentRequest.current.result.then(async (ok) => {
      if (!active) return;
      if (!ok) {
        setFailed(true);
        return;
      }
      try {
        await refreshProfile();
      } finally {
        if (active) navigate(nextPath, { replace: true });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [navigate, nextPath, refreshProfile, search, tokenHash]);

  const invalid = !tokenHash || !supabase || failed;
  return (
    <Card className="mx-auto max-w-md">
      <CardContent className="space-y-3">
        <h1 className="text-xl font-semibold">
          {invalid ? 'לא הצלחנו להיכנס מהקישור' : 'מתחבר ליעדים קהילתיים'}
        </h1>
        {invalid ? (
          <>
            <p role="alert" className="text-sm text-ink-secondary">
              ייתכן שהקישור כבר שימש לכניסה או שפג תוקפו. אפשר לחזור ולבקש מייל חדש.
            </p>
            <Link className="inline-flex min-h-11 items-center font-medium text-action-primary underline" to={nextPath} replace>
              {nextPath.startsWith('/join?') ? 'חזרה להצטרפות' : 'חזרה למסך הכניסה'}
            </Link>
          </>
        ) : <p role="status" className="text-sm text-ink-secondary">בודק את קישור הכניסה.</p>}
      </CardContent>
    </Card>
  );
}
