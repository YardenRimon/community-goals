import * as React from 'react';
import { ArrowRight, ClipboardPaste, Mail } from 'lucide-react';
import { Button, Card, CardContent, Input } from '@/components/ui';
import { useAuth } from '@/lib/authContext';

const OTP_LENGTH = 8;
const RESEND_WAIT_MS = 60_000;
const OTP_PATTERN = new RegExp(`^\\d{${OTP_LENGTH}}$`);

function normalizeCode(value: string) {
  return value.replace(/[\s\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, '');
}

export interface AuthCardProps {
  title?: string;
  description?: string;
  redirectHash?: string;
  onSuccess?: () => void;
}

export function AuthCard({
  title = 'כניסה ליעדים קהילתיים',
  description,
  redirectHash,
  onSuccess,
}: AuthCardProps) {
  const { providers, signInWithPassword, signUpWithPassword, sendEmailOtp, verifyEmailOtp, signInWithGoogle } = useAuth();
  const [mode, setMode] = React.useState<'email' | 'code' | 'password' | 'signup'>('email');
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<string | null>(null);
  const [resendAt, setResendAt] = React.useState(0);
  const [remaining, setRemaining] = React.useState(0);
  const codeRef = React.useRef<HTMLInputElement>(null);
  const emailRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (mode === 'code') codeRef.current?.focus();
  }, [mode]);

  React.useEffect(() => {
    if (!resendAt) return;
    function tick() {
      setRemaining(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)));
    }
    tick();
    const timer = setInterval(tick, 1_000);
    return () => clearInterval(timer);
  }, [resendAt]);

  function changeMode(next: typeof mode) {
    setError(null);
    setStatus(null);
    setCode('');
    setPassword('');
    setMode(next);
    emailRef.current?.focus();
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      await action();
    } catch {
      setError('לא הצלחנו להתחבר כרגע. בדוק את החיבור ונסה שוב.');
    } finally {
      setBusy(false);
    }
  }

  async function requestCode() {
    await run(async () => {
      const result = await sendEmailOtp(email, redirectHash);
      if (!result.ok) {
        setError(result.error ?? 'לא הצלחנו לשלוח קוד. נסה שוב.');
        return;
      }
      setCode('');
      setRemaining(RESEND_WAIT_MS / 1000);
      setResendAt(Date.now() + RESEND_WAIT_MS);
      if (mode === 'code') setStatus('נשלח קוד חדש.');
      setMode('code');
      codeRef.current?.focus();
    });
  }

  async function pasteCode() {
    await run(async () => {
      try {
        const pasted = normalizeCode(await navigator.clipboard.readText());
        if (!OTP_PATTERN.test(pasted)) {
          setError(`יש להעתיק מהמייל את ${OTP_LENGTH} הספרות בלבד.`);
          return;
        }
        setCode(pasted);
        setStatus('הקוד הודבק.');
      } catch {
        setError('בחר ״הדבק״ מתוך שדה הקוד, או הקלד את הספרות מהמייל.');
      }
    });
    codeRef.current?.focus();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (mode === 'email') return requestCode();
    if (mode === 'code' && !OTP_PATTERN.test(code)) {
      setError(`יש להזין את כל ${OTP_LENGTH} הספרות של הקוד שקיבלת.`);
      codeRef.current?.focus();
      return;
    }
    await run(async () => {
      const result = mode === 'code' ? await verifyEmailOtp(email, code)
        : mode === 'signup' ? await signUpWithPassword(email, password, name)
          : await signInWithPassword(email, password);
      if (!result.ok) {
        setError(result.error ?? 'לא הצלחנו להשלים את הכניסה.');
      } else if (result.needsEmailConfirmation) {
        setStatus('שלחנו קישור לאישור המייל. לאחר האישור אפשר להתחבר.');
      } else {
        onSuccess?.();
      }
    });
  }

  return (
    <Card className="mx-auto w-full max-w-md border-t-4 border-t-clay shadow-sm">
      <CardContent className="space-y-5 p-5 sm:p-7">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold leading-tight text-ink-primary">
            {mode === 'code' ? 'בדוק את תיבת המייל' : mode === 'signup' ? 'פתיחת חשבון' : title}
          </h1>
          {mode === 'code' ? (
            <p className="break-words text-sm text-ink-secondary">
              שלחנו קישור כניסה וקוד לכתובת <bdi dir="ltr" className="font-medium">{email.trim()}</bdi>.
            </p>
          ) : description ? <p className="text-sm text-ink-secondary">{description}</p> : null}
        </div>

        {providers.google && mode === 'email' ? (
          <div className="space-y-4">
            <Button
              variant="outline"
              className="w-full"
              disabled={busy}
              onClick={() => void run(async () => {
                const result = await signInWithGoogle(redirectHash);
                if (!result.ok) setError(result.error ?? 'הכניסה עם Google לא הצליחה.');
              })}
            >
              כניסה עם Google
            </Button>
            <div className="flex items-center gap-3 text-sm text-ink-secondary">
              <div className="h-px flex-1 bg-border-subtle" />
              או במייל
              <div className="h-px flex-1 bg-border-subtle" />
            </div>
          </div>
        ) : null}

        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          {mode === 'signup' ? (
            <Input label="שם מלא בעברית" autoComplete="name" value={name}
              onChange={(event) => setName(event.target.value)} required minLength={2} readOnly={busy} />
          ) : null}

          {mode === 'code' ? (
            <Input
              key="otp"
              ref={codeRef}
              label="קוד כניסה"
              hint="אם הקישור במייל לא נפתח, אפשר להשתמש בקוד."
              error={error ?? undefined}
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              enterKeyHint="go"
              className="text-center font-mono font-semibold tracking-wider"
              value={code}
              readOnly={busy}
              onChange={(event) => setCode(normalizeCode(event.target.value))}
            />
          ) : (
            <Input key="email" ref={emailRef} label="כתובת מייל" type="email" dir="ltr"
              autoComplete="email" autoCapitalize="none" spellCheck={false}
              value={email} onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com" required readOnly={busy} />
          )}

          {mode === 'password' || mode === 'signup' ? (
            <Input label="סיסמה" type="password" dir="ltr" readOnly={busy} required
              hint={mode === 'signup' ? 'לפחות שישה תווים' : undefined}
              minLength={mode === 'signup' ? 6 : undefined}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password} onChange={(event) => setPassword(event.target.value)} />
          ) : null}

          {error ? <p role="alert" className={mode === 'code' ? 'sr-only' : 'text-sm text-danger-ink'}>{error}</p> : null}
          {status ? <p role="status" className="text-sm text-success-ink">{status}</p> : null}
          {mode === 'code' ? (
            <Button variant="outline" className="w-full" disabled={busy} onClick={() => void pasteCode()}>
              <ClipboardPaste className="size-[18px]" aria-hidden="true" />
              הדבקת קוד
            </Button>
          ) : null}
          <Button type="submit" className="w-full" loading={busy}>
            {mode === 'email' ? <Mail className="size-[18px]" aria-hidden="true" /> : null}
            {mode === 'email' ? 'שליחת קישור וקוד למייל' : mode === 'signup' ? 'פתיחת חשבון' : 'כניסה'}
          </Button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-x-2 border-t border-border-subtle pt-2">
          {mode === 'code' ? (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => changeMode('email')}>שינוי כתובת</Button>
              <Button variant="ghost" disabled={busy || remaining > 0} onClick={() => void requestCode()}>
                {remaining > 0 ? `שליחה מחדש בעוד ${remaining} שנ׳` : 'שליחה מחדש'}
              </Button>
            </>
          ) : mode === 'email' ? (
            <Button variant="ghost" disabled={busy} onClick={() => changeMode('password')}>כניסה עם סיסמה</Button>
          ) : (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => changeMode('email')}>
                <ArrowRight className="size-4" aria-hidden="true" /> כניסה עם קוד
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => changeMode(mode === 'signup' ? 'password' : 'signup')}>
                {mode === 'signup' ? 'יש לי חשבון' : 'פתיחת חשבון עם סיסמה'}
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
