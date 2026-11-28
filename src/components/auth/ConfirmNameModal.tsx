import * as React from 'react';
import { UserCheck } from 'lucide-react';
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

export function ConfirmNameModal() {
  const { profile, confirmDisplayNameHe, signOut } = useAuth();
  const [name, setName] = React.useState(profile?.display_name_he ?? '');
  const [busy, setBusy] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (profile?.display_name_he) {
      setName(profile.display_name_he);
    }
  }, [profile?.display_name_he]);

  if (!profile || profile.name_confirmed) {
    return null;
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await confirmDisplayNameHe(name);
      if (!res.ok) {
        setErrorMsg(res.error ?? 'לא ניתן לשמור את השם.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4">
      <Card className="w-full max-w-md shadow-lg">
        <CardHeader>
          <CardTitle>אישור שם מלא בעברית</CardTitle>
          <CardDescription>
            השם שיוגדר כאן יוצג לחברי השולחן והמנחים לצד היעדים וההצבעות שלך.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#0F172A]">שם מלא לתצוגה</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="למשל: יעל שפירא"
                autoFocus
              />
            </div>

            {errorMsg ? (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-sm text-[#B91C1C]">
                {errorMsg}
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void signOut();
                }}
              >
                התנתק
              </Button>
              <Button type="submit" loading={busy}>
                <UserCheck className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                <span>אישור והמשך</span>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
