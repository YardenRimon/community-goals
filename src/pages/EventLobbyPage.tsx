import * as React from 'react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, KeyRound, Lock, Users } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CompactGoalRow,
  EmptyState,
  Input,
  StatusBadge,
} from '@/components/ui';
import { useAuth } from '@/lib/authContext';
import { computeInterGroupMetrics, type ComputedInterGroupGoal, type Stage4GroupGoalInput } from '@/lib/scoring';
import { supabase } from '@/lib/supabase';
import type { Database, TableStage } from '@/types/database';

type EventRow = Database['public']['Tables']['events']['Row'];
type ParticipantRow = Database['public']['Tables']['event_participants']['Row'];

interface LobbyTableItem {
  table_id: string;
  table_number: number;
  name: string;
  current_stage: TableStage;
}

export function EventLobbyPage() {
  const { eventId } = useParams();
  const { user } = useAuth();
  return <EventLobby key={JSON.stringify([eventId, user?.id])} />;
}

function EventLobby() {
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  const [eventRow, setEventRow] = React.useState<EventRow | null>(null);
  const [participantRow, setParticipantRow] = React.useState<ParticipantRow | null>(null);
  const [tables, setTables] = React.useState<LobbyTableItem[]>([]);
  const [finalGoals, setFinalGoals] = React.useState<ComputedInterGroupGoal[]>([]);
  const [tableCodeInput, setTableCodeInput] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [loadError, setLoadError] = React.useState(false);
  const loadSequence = React.useRef(0);
  const [loading, setLoading] = React.useState(true);

  const loadLobby = React.useCallback(async () => {
    if (!supabase || !eventId || !user) return;
    const request = ++loadSequence.current;
    try {
      const [{ data: ev, error: eventError }, { data: ep, error: participantError }, { data: tbls, error: tableError }] = await Promise.all([
        supabase.rpc('read_events', { p_event_id: eventId }).maybeSingle(),
        supabase
          .from('event_participants')
          .select('*')
          .eq('event_id', eventId)
          .eq('user_id', user.id)
          .maybeSingle(),
        supabase.rpc('list_event_tables_for_lobby', { p_event_id: eventId }),
      ]);

      if (request !== loadSequence.current) return;
      const readError = eventError ?? participantError ?? tableError;
      if (readError) throw readError;

      if (ev && ep?.table_id && ev.status !== 'locked') {
        navigate(`/tables/${ep.table_id}`, { replace: true });
        return;
      }

      if (ev?.status === 'locked') {
        const [{ data: interGoals, error: interGoalsError }, { data: groupGoals, error: groupGoalsError }] = await Promise.all([
          supabase.from('inter_group_unified_goals').select('*').eq('event_id', eventId),
          supabase.rpc('read_published_event_results', { p_event_id: eventId }),
        ]);

        if (request !== loadSequence.current) return;
        if (interGoalsError || groupGoalsError) throw interGoalsError ?? groupGoalsError;

        const linked: Stage4GroupGoalInput[] = (groupGoals ?? []).map((goal) => ({
          id: goal.id,
          tableId: goal.table_id,
          tableNumber: goal.table_number,
          tableName: goal.table_name,
          title: goal.title,
          interGroupUnifiedGoalId: goal.inter_group_unified_goal_id,
          pointsEarned: Number(goal.points_earned),
          votersCount: Number(goal.voters_count),
          tableVotersTotal: Number(goal.table_voters_total),
          tableMaxPointsPerGoal: goal.table_max_points_per_goal,
          authors: [],
        }));

        setFinalGoals(
          computeInterGroupMetrics(
            (interGoals ?? []).map((ig) => ({
              id: ig.id,
              title: ig.title,
              manualSortOrder: ig.manual_sort_order,
              notes: ig.notes,
            })),
            linked,
            (tbls ?? []).length,
          ),
        );
      }
      setEventRow(ev);
      setParticipantRow(ep);
      setTables(tbls ?? []);
      setLoadError(false);
    } catch {
      if (request === loadSequence.current) setLoadError(true);
    } finally {
      if (request === loadSequence.current) setLoading(false);
    }
  }, [eventId, navigate, user]);

  React.useEffect(() => {
    if (!authLoading && user) {
      void loadLobby();
    }
    return () => { loadSequence.current++; };
  }, [authLoading, loadLobby, user]);

  React.useEffect(() => {
    if (!supabase || !eventId || !user) return;
    const channel = supabase
      .channel(`lobby-${eventId}-${user.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'event_participants', filter: `event_id=eq.${eventId}` },
        () => {
          void loadLobby();
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${eventId}` },
        () => {
          void loadLobby();
        },
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [eventId, loadLobby, user]);

  async function handleJoinTableCode(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !tableCodeInput.trim()) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('join_with_access', {
        p_code: tableCodeInput.trim(),
        p_token: null,
      });
      if (error || !data || data.length === 0) {
        setErrorMsg(error?.message ?? 'קוד השולחן אינו תקף.');
        return;
      }
      const res = data[0];
      if (res.table_id) {
        navigate(`/tables/${res.table_id}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handlePickTable(tableId: string) {
    if (!supabase || !eventId) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const { error } = await supabase.rpc('pick_lobby_table', {
        p_event_id: eventId,
        p_table_id: tableId,
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      navigate(`/tables/${tableId}`);
    } finally {
      setBusy(false);
    }
  }

  if ((loading && user) || authLoading) {
    return (
      <Card className="mx-auto max-w-2xl">
        <CardContent className="p-6 text-center text-sm text-ink-secondary">
          טוען את המתנה לשיבוץ...
        </CardContent>
      </Card>
    );
  }

  if (!eventRow) {
    return (
      <EmptyState
        icon={<Users className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
        title={loadError ? 'לא הצלחנו לטעון את האירוע' : 'אין גישה לאירוע זה'}
        description={loadError ? 'בדוק את החיבור ונסה שוב.' : 'חזור למסך הראשי והזן קוד הצטרפות תקין.'}
        action={loadError ? <Button onClick={() => void loadLobby()}>נסה שוב</Button> : undefined}
      />
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Breadcrumbs items={[
        { label: eventRow.title },
        { label: eventRow.status === 'locked' ? 'תוצאות האירוע' : 'המתנה לשיבוץ לשולחן' },
      ]} />
      {loadError ? (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning-ink">
          לא הצלחנו לעדכן את השיבוץ לשולחן.
          <Button variant="outline" onClick={() => void loadLobby()}>נסה שוב</Button>
        </div>
      ) : null}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>{eventRow.title}</CardTitle>
              <CardDescription>{eventRow.event_date}</CardDescription>
            </div>
            <StatusBadge tone={eventRow.status === 'locked' ? 'primary' : 'success'}>
              {eventRow.status === 'locked' ? 'האירוע הסתיים · תוצאות סופיות' : 'המתנה לשיבוץ'}
            </StatusBadge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {participantRow?.table_id ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success-border bg-success-soft p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-success-ink">
                <CheckCircle2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                <span>שובצת לשולחן עבודה</span>
              </div>
              <Button size="sm" onClick={() => navigate(`/tables/${participantRow.table_id}`)}>
                כניסה לשולחן
              </Button>
            </div>
          ) : eventRow.status !== 'locked' ? (
            <div className="flex items-start gap-3 rounded-xl border border-action-border bg-action-soft p-4">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-action-primary" strokeWidth={1.75} aria-hidden="true" />
              <div className="space-y-1">
                <div className="text-sm font-semibold text-ink-primary">
                  ממתין לשיבוץ לשולחן עבודה
                </div>
                <p className="text-sm text-ink-secondary">
                  ברגע שמנהל האירוע ישבץ אותך לשולחן – המסך יעבור אוטומטית לשולחן שלך. ניתן גם
                  להזין כאן את קוד השולחן שעל השולחן שלך.
                </p>
              </div>
            </div>
          ) : null}

          {eventRow.status !== 'locked' ? (
            <form onSubmit={handleJoinTableCode} className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Input
                  dir="ltr"
                  label="קוד שולחן"
                    autoCapitalize="characters"
                    spellCheck={false}
                    value={tableCodeInput}
                  onChange={(e) => setTableCodeInput(e.target.value.toUpperCase())}
                  placeholder="הזן קוד שולחן (למשל T1-A4K)"
                  aria-label="קוד שולחן"
                />
              </div>
              <Button type="submit" loading={busy} disabled={!tableCodeInput.trim()}>
                <KeyRound className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                <span>הצטרף לשולחן</span>
              </Button>
            </form>
          ) : null}

          {errorMsg ? (
            <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">
              {errorMsg}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {eventRow.status !== 'locked' && eventRow.allow_participant_table_switch && tables.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>בחירת שולחן עצמאית</CardTitle>
            <CardDescription>בחר את השולחן שבו אתה יושב כעת:</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {tables.map((t) => (
              <Button
                key={t.table_id}
                variant="outline"
                className="justify-between"
                disabled={busy}
                onClick={() => {
                  void handlePickTable(t.table_id);
                }}
              >
                <span>{t.name}</span>
                <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </Button>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {eventRow.status === 'locked' ? (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-action-primary" strokeWidth={1.75} aria-hidden="true" />
              <CardTitle>היעדים האחודים של האירוע ({finalGoals.length})</CardTitle>
            </div>
            <CardDescription>
              תוצר סופי לאחר שלב 4 – איחוד היעדים בין כלל הקבוצות באירוע.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {finalGoals.length === 0 ? (
              <p className="text-sm text-ink-secondary">טרם פורסמו יעדים אחודים סופיים.</p>
            ) : (
              finalGoals.map((goal, idx) => (
                <CompactGoalRow
                  key={goal.id}
                  title={`${idx + 1}. ${goal.title}`}
                  primaryMetric={`${goal.supportingTablesCount} מתוך ${goal.totalEventTablesCount} שולחנות`}
                >
                  <div className="space-y-1.5 text-sm text-ink-secondary">
                    <div>שולחנות תומכים: {goal.tableNames.join(', ')}</div>
                    {goal.notes ? <div>הערות סיכום: {goal.notes}</div> : null}
                  </div>
                </CompactGoalRow>
              ))
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
