import * as React from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { KeyRound, LogIn, Mail, UserPlus } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@/components/ui';
import { useAuth } from '@/lib/authContext';

export interface AuthCardProps {
  title?: string;
  description?: string;
  redirectHash?: string;
  onSuccess?: () => void;
}

export function AuthCard({
  title = 'כניסה למערכת',
  description = 'התחבר כדי להצטרף לאירוע, לשולחן העבודה או לניהול המערכת.',
  redirectHash,
  onSuccess,
}: AuthCardProps) {
  const {
    providers,
    signInWithPassword,
    signUpWithPassword,
    sendEmailOtp,
    verifyEmailOtp,
    signInWithGoogle,
  } = useAuth();

  const [mode, setMode] = React.useState<'password' | 'otp'>(redirectHash ? 'otp' : 'password');
  const [isSignUp, setIsSignUp] = React.useState(false);
  const [displayNameHe, setDisplayNameHe] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [otpCode, setOtpCode] = React.useState('');
  const [otpSent, setOtpSent] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [infoMsg, setInfoMsg] = React.useState<string | null>(null);
  const otpInputId = React.useId();

  async function handlePasswordSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim() || !password) {
      setErrorMsg('יש למלא כתובת אימייל וסיסמה.');
      return;
    }
    if (isSignUp && displayNameHe.trim().length < 2) {
      setErrorMsg('יש למלא שם מלא בעברית (לפחות 2 תווים).');
      return;
    }

    setBusy(true);
    try {
      const res = isSignUp
        ? await signUpWithPassword(email, password, displayNameHe)
        : await signInWithPassword(email, password);

      if (!res.ok) {
        setErrorMsg(res.error ?? 'שגיאה בהתחברות');
        return;
      }
      if (res.needsEmailConfirmation) {
        setInfoMsg('נשלח מייל אישור לתיבתך. אשר את הקישור ולאחר מכן התחבר.');
        return;
      }
      onSuccess?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleSendOtp(event: React.FormEvent) {
    event.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setErrorMsg('יש להזין כתובת אימייל.');
      return;
    }
    setBusy(true);
    try {
      const res = await sendEmailOtp(email);
      if (!res.ok) {
        setErrorMsg(res.error ?? 'לא ניתן לשלוח קוד למייל.');
        return;
      }
      setOtpSent(true);
      setInfoMsg('שלחנו קוד אימות לכתובת האימייל שלך.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(event: React.FormEvent) {
    event.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!otpCode.trim()) {
      setErrorMsg('יש להזין את הקוד שקיבלת במייל.');
      return;
    }
    setBusy(true);
    try {
      const res = await verifyEmailOtp(email, otpCode);
      if (!res.ok) {
        setErrorMsg(res.error ?? 'הקוד שגוי או פג תוקף.');
        return;
      }
      onSuccess?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleLogin() {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const res = await signInWithGoogle(redirectHash);
      if (!res.ok) {
        setErrorMsg(res.error ?? 'חיבור Google אינו מופעל כרגע בפרויקט.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {providers.google ? (
          <>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={busy}
              onClick={() => {
                void handleGoogleLogin();
              }}
            >
              <LogIn className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
              <span>המשך עם חשבון Google</span>
            </Button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[#E2E8F0]" />
              <span className="mx-3 shrink text-xs text-[#475569]">או באמצעות אימייל</span>
              <div className="flex-grow border-t border-[#E2E8F0]" />
            </div>
          </>
        ) : null}

        <Tabs.Root
          value={mode}
          onValueChange={(val) => {
            setMode(val as 'password' | 'otp');
            setErrorMsg(null);
            setInfoMsg(null);
          }}
          dir="rtl"
        >
          <Tabs.List className="grid w-full grid-cols-2 rounded-lg bg-[#F1F5F9] p-1">
            <Tabs.Trigger
              value="password"
              className="rounded-md px-3 py-1.5 text-sm font-medium text-[#475569] transition data-[state=active]:bg-[#FFFFFF] data-[state=active]:text-[#0F172A] data-[state=active]:shadow-xs"
            >
              אימייל וסיסמה
            </Tabs.Trigger>
            <Tabs.Trigger
              value="otp"
              className="rounded-md px-3 py-1.5 text-sm font-medium text-[#475569] transition data-[state=active]:bg-[#FFFFFF] data-[state=active]:text-[#0F172A] data-[state=active]:shadow-xs"
            >
              קוד חד-פעמי למייל
            </Tabs.Trigger>
          </Tabs.List>

          <Tabs.Content value="password" className="mt-4 space-y-3">
            <form onSubmit={handlePasswordSubmit} className="space-y-3">
              {isSignUp ? (
                <div className="space-y-1">
                  <label className="block text-sm font-medium text-[#0F172A]">
                    שם מלא בעברית
                  </label>
                  <Input
                    value={displayNameHe}
                    onChange={(e) => setDisplayNameHe(e.target.value)}
                    placeholder="למשל: דורי רימון"
                    autoComplete="name"
                  />
                </div>
              ) : null}

              <div className="space-y-1">
                <label className="block text-sm font-medium text-[#0F172A]">אימייל</label>
                <Input
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  autoComplete="email"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-sm font-medium text-[#0F172A]">סיסמה</label>
                <Input
                  type="password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="לפחות 6 תווים"
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                />
              </div>

              <Button type="submit" className="w-full" loading={busy}>
                {isSignUp ? (
                  <>
                    <UserPlus className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                    <span>הרשמה וכניסה</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                    <span>התחברות</span>
                  </>
                )}
              </Button>

              <button
                type="button"
                onClick={() => {
                  setIsSignUp((prev) => !prev);
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className="w-full py-1 text-center text-sm font-medium text-[#1D4ED8] hover:underline"
              >
                {isSignUp ? 'כבר יש לך חשבון? לחץ להתחברות' : 'משתמש חדש? פתח חשבון בקלות'}
              </button>
            </form>
          </Tabs.Content>

          <Tabs.Content value="otp" className="mt-4 space-y-3">
            {!otpSent ? (
              <form onSubmit={handleSendOtp} className="space-y-3">
                <div className="space-y-1">
                  <label className="block text-sm font-medium text-[#0F172A]">
                    כתובת אימייל לקבלת קוד
                  </label>
                  <Input
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                  />
                </div>
                <Button type="submit" className="w-full" loading={busy}>
                  <Mail className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                  <span>שלח קוד חד-פעמי</span>
                </Button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor={otpInputId} className="block text-sm font-medium text-[#0F172A]">
                    קוד האימות שנשלח אל {email}
                  </label>
                  <Input
                    id={otpInputId}
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full" loading={busy}>
                  אמת והתחבר
                </Button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpCode('');
                  }}
                  className="w-full py-1 text-center text-sm text-[#475569] hover:underline"
                >
                  שינוי כתובת אימייל או שליחה חוזרת
                </button>
              </form>
            )}
          </Tabs.Content>
        </Tabs.Root>

        {errorMsg ? (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-sm text-[#B91C1C]">
            {errorMsg}
          </div>
        ) : null}

        {infoMsg ? (
          <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-sm text-[#15803D]">
            {infoMsg}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
