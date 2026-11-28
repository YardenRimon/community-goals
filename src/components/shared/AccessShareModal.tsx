import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, X } from 'lucide-react';
import { Button, Input, StatusBadge } from '@/components/ui';

export interface AccessShareModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  code: string;
  joinUrl: string;
  roleLabel: string;
}

export function AccessShareModal({ open, onClose, title, subtitle, code, joinUrl, roleLabel }: AccessShareModalProps) {
  const [message, setMessage] = React.useState('');
  const codeRef = React.useRef<HTMLInputElement>(null);
  const urlRef = React.useRef<HTMLInputElement>(null);
  const triggerRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => setMessage(''), [open, code, joinUrl]);

  async function copyValue(field: HTMLInputElement | null) {
    if (!field) return;
    try {
      await navigator.clipboard.writeText(field.value);
      setMessage(field === codeRef.current ? 'הקוד הועתק.' : 'הקישור הועתק.');
    } catch {
      field.focus();
      field.select();
      setMessage('אפשר להעתיק ידנית את הטקסט המסומן.');
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/45 p-4 print:hidden">
          <Dialog.Content
            className="mx-auto my-3 w-full max-w-md space-y-4 rounded-xl bg-surface p-4 shadow-xl sm:my-10 sm:p-5"
            onOpenAutoFocus={() => {
              triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            }}
            onCloseAutoFocus={(event) => {
              if (!triggerRef.current?.isConnected) return;
              event.preventDefault();
              triggerRef.current.focus();
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
                <Dialog.Description className="text-sm text-ink-secondary">{subtitle}</Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label="סגירת חלון"><X className="size-5" /></Button>
              </Dialog.Close>
            </div>

            <StatusBadge tone="primary">{roleLabel}</StatusBadge>
            {joinUrl ? (
              <div className="flex justify-center rounded-lg border border-border-subtle bg-white p-2">
                <QRCodeSVG value={joinUrl} size={192} includeMargin title="קוד QR להצטרפות" />
              </div>
            ) : null}
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
              <Input ref={codeRef} label="קוד גישה" readOnly dir="ltr" value={code} className="font-mono" />
              <Button variant="outline" onClick={() => void copyValue(codeRef.current)}>
                <Copy className="size-4" aria-hidden="true" /> העתקת קוד
              </Button>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
              <Input ref={urlRef} label="קישור להצטרפות" readOnly dir="ltr" value={joinUrl} />
              <Button variant="outline" onClick={() => void copyValue(urlRef.current)}>
                <Copy className="size-4" aria-hidden="true" /> העתקת קישור
              </Button>
            </div>
            {message ? <p role="status" className="text-sm text-ink-secondary">{message}</p> : null}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
