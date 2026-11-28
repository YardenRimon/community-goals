import * as React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, QrCode, X } from 'lucide-react';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui';

export interface AccessShareModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  code: string;
  joinUrl: string;
  roleLabel: string;
}

export function AccessShareModal({
  open,
  onClose,
  title,
  subtitle,
  code,
  joinUrl,
  roleLabel,
}: AccessShareModalProps) {
  const [copiedKey, setCopiedKey] = React.useState<'code' | 'url' | null>(null);

  if (!open) return null;

  async function copyValue(value: string, key: 'code' | 'url') {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4">
      <Card className="w-full max-w-md shadow-xl">
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-[#1D4ED8]" strokeWidth={1.75} aria-hidden="true" />
              <CardTitle>{title}</CardTitle>
            </div>
            <CardDescription>{subtitle}</CardDescription>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="סגור חלון">
            <X className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex justify-center">
            <StatusBadge tone="primary">{roleLabel}</StatusBadge>
          </div>

          <div className="flex justify-center rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4">
            <QRCodeSVG value={joinUrl} size={200} includeMargin />
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[#475569]">קוד גישה קצר להקלדה:</div>
            <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2">
              <span dir="ltr" className="font-mono text-lg font-semibold tracking-wider text-[#0F172A]">
                {code}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void copyValue(code, 'code');
                }}
              >
                {copiedKey === 'code' ? (
                  <>
                    <Check className="h-4 w-4 text-[#15803D]" strokeWidth={1.75} aria-hidden="true" />
                    <span>הועתק</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>העתק קוד</span>
                  </>
                )}
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-[#475569]">קישור ישיר להפצה:</div>
            <div className="flex items-center gap-2">
              <div
                dir="ltr"
                className="flex-1 truncate rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]"
              >
                {joinUrl}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void copyValue(joinUrl, 'url');
                }}
              >
                {copiedKey === 'url' ? (
                  <>
                    <Check className="h-4 w-4 text-[#15803D]" strokeWidth={1.75} aria-hidden="true" />
                    <span>הועתק</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>העתק קישור</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
