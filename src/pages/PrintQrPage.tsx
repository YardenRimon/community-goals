import * as React from 'react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowRight, Printer } from 'lucide-react';
import { Button, Card, CardContent, StatusBadge } from '@/components/ui';
import { buildJoinUrl } from '@/lib/codes';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/types/database';

type EventRow = Database['public']['Tables']['events']['Row'];
type TableRow = Database['public']['Tables']['event_tables']['Row'];

export function PrintQrPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();

  const [eventRow, setEventRow] = React.useState<EventRow | null>(null);
  const [tables, setTables] = React.useState<TableRow[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    async function load() {
      if (!supabase || !eventId) return;
      const [{ data: ev }, { data: tbls }] = await Promise.all([
        supabase.rpc('read_events', { p_event_id: eventId }).single(),
        supabase
          .rpc('read_event_tables', { p_event_id: eventId })
          .order('table_number', { ascending: true }),
      ]);
      setEventRow(ev ?? null);
      setTables(tbls ?? []);
      setLoading(false);
    }
    void load();
  }, [eventId]);

  if (loading) {
    return <div className="p-6 text-center text-sm text-ink-secondary">טוען דף QR להדפסה...</div>;
  }

  if (!eventRow?.manager_join_code) {
    return <div className="p-6 text-center text-sm text-danger-ink">הדף זמין למנהלי האירוע בלבד.</div>;
  }

  return (
    <div className="space-y-6">
      <Breadcrumbs items={[
        { label: eventRow.title, to: `/events/${eventRow.id}/manage` },
        { label: 'הדפסת קודי הצטרפות' },
      ]} />
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="outline" size="sm" onClick={() => navigate(`/events/${eventRow.id}/manage`)}>
          <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>חזרה לניהול האירוע</span>
        </Button>
        <Button onClick={() => window.print()}>
          <Printer className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
          <span>הדפס דפי שולחנות ודף מנחים</span>
        </Button>
      </div>

      {/* כרטיסי שולחן למשתתפים (להדפסה והנחה על כל שולחן) */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {tables.map((table) => {
          const url = buildJoinUrl({ token: table.participant_join_token });
          return (
            <Card key={table.id} className="break-inside-avoid border-2 border-border-subtle">
              <CardContent className="flex flex-col items-center space-y-3 p-6 text-center">
                <StatusBadge tone="primary">משתתפי השולחן</StatusBadge>
                <div className="text-sm text-ink-secondary">{eventRow.title}</div>
                <h2 className="text-2xl font-semibold text-ink-primary">{table.name}</h2>
                <div className="rounded-xl border border-border-subtle bg-surface p-3">
                  <QRCodeSVG value={url} size={170} includeMargin />
                </div>
                <div className="text-sm text-ink-secondary">
                  סרקו להצטרפות מהטלפון או הזינו קוד:
                </div>
                <div
                  dir="ltr"
                  className="rounded-lg bg-panel px-4 py-1.5 font-mono text-xl font-semibold tracking-wider text-ink-primary"
                >
                  {table.participant_join_code}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* דף מרוכז למנחי שולחנות וללובי אירוע */}
      <Card className="break-before-page border-2 border-action-border">
        <CardContent className="space-y-4 p-6">
          <div className="border-b border-border-subtle pb-3">
            <h2 className="text-lg font-semibold text-ink-primary">
              קודי הצטרפות לאירוע ולמנחים – {eventRow.title}
            </h2>
            <p className="text-sm text-ink-secondary">דף עזר למוביל האירוע ולמנחי השולחנות בלבד.</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-border-subtle p-4 space-y-2">
              <div className="font-semibold text-ink-primary">הצטרפות לאירוע ללא שיוך לשולחן</div>
              <div className="flex items-center gap-3">
                <QRCodeSVG
                  value={buildJoinUrl({ token: eventRow.participant_lobby_token })}
                  size={84}
                />
                <div className="space-y-1">
                  <div className="text-xs text-ink-secondary">קוד הצטרפות למשתתפים:</div>
                  <div dir="ltr" className="font-mono text-base font-semibold text-ink-primary">
                    {eventRow.participant_lobby_code}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border-subtle p-4 space-y-2">
              <div className="font-semibold text-action-primary">הצטרפות מנהל אירוע (שלב 4 ופתיחת שולחנות)</div>
              <div className="flex items-center gap-3">
                <QRCodeSVG
                  value={buildJoinUrl({ token: eventRow.manager_join_token })}
                  size={84}
                />
                <div className="space-y-1">
                  <div className="text-xs text-ink-secondary">קוד מנהל אירוע:</div>
                  <div dir="ltr" className="font-mono text-base font-semibold text-action-primary">
                    {eventRow.manager_join_code}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tables.map((table) => (
              <div
                key={`fac-${table.id}`}
                className="flex items-center gap-3 rounded-xl border border-border-subtle p-3"
              >
                <QRCodeSVG
                  value={buildJoinUrl({ token: table.facilitator_join_token })}
                  size={72}
                />
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-ink-primary">מנחה {table.name}</div>
                  <div className="text-xs text-ink-secondary">קוד מנחה:</div>
                  <div dir="ltr" className="font-mono text-sm font-semibold text-action-primary">
                    {table.facilitator_join_code}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
