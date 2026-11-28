import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { UserCheck } from 'lucide-react';
import {
  Button,
  CardContent,
  CardHeader,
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
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/45 p-4">
          <Dialog.Content
            className="mx-auto my-4 w-full max-w-md rounded-xl bg-surface shadow-lg sm:my-12"
            onEscapeKeyDown={(event) => event.preventDefault()}
            onInteractOutside={(event) => event.preventDefault()}
          >
        <CardHeader>
          <Dialog.Title className="text-lg font-semibold">אישור שם מלא בעברית</Dialog.Title>
          <Dialog.Description className="text-sm text-ink-secondary">
            השם שיוגדר כאן יוצג לחברי השולחן והמנחים לצד היעדים וההצבעות שלך.
          </Dialog.Description>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="שם מלא לתצוגה"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="למשל: יעל שפירא"
              autoComplete="name"
              error={errorMsg ?? undefined}
              required
              minLength={2}
              readOnly={busy}
            />
            {errorMsg ? <span role="alert" className="sr-only">{errorMsg}</span> : null}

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
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
