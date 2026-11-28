import * as React from 'react';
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
    return <div className="p-6 text-center text-sm text-[#475569]">טוען דף QR להדפסה...</div>;
  }

  if (!eventRow?.manager_join_code) {
    return <div className="p-6 text-center text-sm text-[#B91C1C]">הדף זמין למנהלי האירוע בלבד.</div>;
  }

  return (
    <div className="space-y-6">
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
            <Card key={table.id} className="break-inside-avoid border-2 border-[#E2E8F0]">
              <CardContent className="flex flex-col items-center space-y-3 p-6 text-center">
                <StatusBadge tone="primary">משתתפי השולחן</StatusBadge>
                <div className="text-sm text-[#475569]">{eventRow.title}</div>
                <h2 className="text-2xl font-semibold text-[#0F172A]">{table.name}</h2>
                <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-3">
                  <QRCodeSVG value={url} size={170} includeMargin />
                </div>
                <div className="text-sm text-[#475569]">
                  סרקו להצטרפות מהטלפון או הזינו קוד:
                </div>
                <div
                  dir="ltr"
                  className="rounded-lg bg-[#F1F5F9] px-4 py-1.5 font-mono text-xl font-semibold tracking-wider text-[#0F172A]"
                >
                  {table.participant_join_code}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* דף מרוכז למנחי שולחנות וללובי אירוע */}
      <Card className="break-before-page border-2 border-[#BFDBFE]">
        <CardContent className="space-y-4 p-6">
          <div className="border-b border-[#E2E8F0] pb-3">
            <h2 className="text-lg font-semibold text-[#0F172A]">
              ריכוז קודים וקישורי גישה למנחים וללובי – {eventRow.title}
            </h2>
            <p className="text-sm text-[#475569]">דף עזר למוביל האירוע ולמנחי השולחנות בלבד.</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-[#E2E8F0] p-4 space-y-2">
              <div className="font-semibold text-[#0F172A]">לובי אירוע (כללי ללא שולחן)</div>
              <div className="flex items-center gap-3">
                <QRCodeSVG
                  value={buildJoinUrl({ token: eventRow.participant_lobby_token })}
                  size={84}
                />
                <div className="space-y-1">
                  <div className="text-xs text-[#475569]">קוד לובי למשתתפים:</div>
                  <div dir="ltr" className="font-mono text-base font-semibold text-[#0F172A]">
                    {eventRow.participant_lobby_code}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] p-4 space-y-2">
              <div className="font-semibold text-[#1D4ED8]">הצטרפות מנהל אירוע (שלב 4 ופתיחת שולחנות)</div>
              <div className="flex items-center gap-3">
                <QRCodeSVG
                  value={buildJoinUrl({ token: eventRow.manager_join_token })}
                  size={84}
                />
                <div className="space-y-1">
                  <div className="text-xs text-[#475569]">קוד מנהל אירוע:</div>
                  <div dir="ltr" className="font-mono text-base font-semibold text-[#1D4ED8]">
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
                className="flex items-center gap-3 rounded-xl border border-[#E2E8F0] p-3"
              >
                <QRCodeSVG
                  value={buildJoinUrl({ token: table.facilitator_join_token })}
                  size={72}
                />
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-[#0F172A]">מנחה {table.name}</div>
                  <div className="text-xs text-[#475569]">קוד מנחה:</div>
                  <div dir="ltr" className="font-mono text-sm font-semibold text-[#1D4ED8]">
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
