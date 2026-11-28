import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  Calendar,
  Check,
  Copy,
  Database,
  FolderPlus,
  KeyRound,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react';
import { AuthCard } from '@/components/auth/AuthCard';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  StatusBadge,
} from '@/components/ui';
import { useAuth, type ProfileRow } from '@/lib/authContext';
import { generateEventCode, generateTableCodes } from '@/lib/codes';
import { MIGRATION_0002_SQL, supabase, type SupabaseConnectionResult } from '@/lib/supabase';
import type { Database as DbTypes, EventStatus, TableRole } from '@/types/database';

type OrganizationRow = DbTypes['public']['Tables']['organizations']['Row'];
type EventRow = DbTypes['public']['Tables']['events']['Row'];

interface MyEventParticipation {
  event: EventRow;
  organizationName: string;
  isManager: boolean;
  tableId: string | null;
  tableName: string | null;
  tableRole: TableRole | null;
}

export interface DashboardPageProps {
  connection: SupabaseConnectionResult;
  checkingConnection: boolean;
  onRecheckConnection: () => void;
}

const STATUS_LABELS: Record<EventStatus, { label: string; tone: 'neutral' | 'success' | 'primary' }> = {
  draft: { label: 'טיוטה', tone: 'neutral' },
  active: { label: 'פעיל', tone: 'success' },
  locked: { label: 'הסתיים · התוצאות פורסמו', tone: 'primary' },
};

export function DashboardPage({
  connection,
  checkingConnection,
  onRecheckConnection,
}: DashboardPageProps) {
  const navigate = useNavigate();
  const { user, profile, loading } = useAuth();

  const [joinCode, setJoinCode] = React.useState('');
  const [joinBusy, setJoinBusy] = React.useState(false);
  const [joinError, setJoinError] = React.useState<string | null>(null);

  const [sqlCopied, setSqlCopied] = React.useState(false);

  // Admin & User event lists
  const [organizations, setOrganizations] = React.useState<OrganizationRow[]>([]);
  const [allEvents, setAllEvents] = React.useState<EventRow[]>([]);
  const [myParticipations, setMyParticipations] = React.useState<MyEventParticipation[]>([]);
  const [allProfiles, setAllProfiles] = React.useState<ProfileRow[]>([]);
  const [dataLoading, setDataLoading] = React.useState(false);

  // Create Organization form
  const [newOrgName, setNewOrgName] = React.useState('');
  const [newOrgNotes, setNewOrgNotes] = React.useState('');
  const [orgBusy, setOrgBusy] = React.useState(false);

  const [editingOrganization, setEditingOrganization] = React.useState<OrganizationRow | null>(null);

  // Create Event form
  const [selectedOrgId, setSelectedOrgId] = React.useState('');
  const [newEventTitle, setNewEventTitle] = React.useState('');
  const [newEventDate, setNewEventDate] = React.useState(
    () => new Date().toISOString().slice(0, 10),
  );
  const [initialTablesCount, setInitialTablesCount] = React.useState('4');
  const [eventBusy, setEventBusy] = React.useState(false);
  const [adminError, setAdminError] = React.useState<string | null>(null);

  // Filter for knowledge repository
  const [filterOrgId, setFilterOrgId] = React.useState<string>('all');
  const [filterStatus, setFilterStatus] = React.useState<string>('all');

  const isSuperAdmin = profile?.system_role === 'super_admin';

  const loadDashboardData = React.useCallback(async () => {
    if (!supabase || !user || connection.status !== 'connected') return;
    setDataLoading(true);
    try {
      const { data: orgsData } = await supabase
        .from('organizations')
        .select('*')
        .order('created_at', { ascending: false });

      const orgList = orgsData ?? [];
      setOrganizations(orgList);
      if (orgList.length > 0 && !selectedOrgId) {
        setSelectedOrgId(orgList[0].id);
      }

      const { data: eventsData } = await supabase
        .rpc('read_events')
        .order('event_date', { ascending: false });

      const eventList = eventsData ?? [];
      setAllEvents(eventList);

      if (isSuperAdmin) {
        const { data: profilesData } = await supabase
          .from('profiles')
          .select('*')
          .order('created_at', { ascending: false });
        setAllProfiles(profilesData ?? []);
      }

      // Build user's direct participations / manager roles
      const [{ data: myManagers }, { data: myParticipants }] = await Promise.all([
        supabase.from('event_managers').select('event_id').eq('user_id', user.id),
        supabase.from('event_participants').select('event_id, table_id, table_role').eq('user_id', user.id),
      ]);

      const managerSet = new Set((myManagers ?? []).map((m) => m.event_id));
      const participantByEvent = new Map(
        (myParticipants ?? []).map((p) => [p.event_id, p]),
      );

      const tableIds = (myParticipants ?? [])
        .map((p) => p.table_id)
        .filter((id): id is string => Boolean(id));

      const tableNameMap = new Map<string, string>();
      if (tableIds.length > 0) {
        const { data: tablesData } = await supabase
          .from('event_tables')
          .select('id, name')
          .in('id', tableIds);
        for (const tbl of tablesData ?? []) {
          tableNameMap.set(tbl.id, tbl.name);
        }
      }

      const orgNameMap = new Map(orgList.map((o) => [o.id, o.name]));
      const items: MyEventParticipation[] = [];
      for (const ev of eventList) {
        const isMgr = managerSet.has(ev.id);
        const part = participantByEvent.get(ev.id);
        if (!isMgr && !part) continue;
        items.push({
          event: ev,
          organizationName: orgNameMap.get(ev.organization_id) ?? 'קהילה',
          isManager: isMgr,
          tableId: part?.table_id ?? null,
          tableName: part?.table_id ? (tableNameMap.get(part.table_id) ?? 'שולחן') : null,
          tableRole: part?.table_role ?? null,
        });
      }
      setMyParticipations(items);
    } finally {
      setDataLoading(false);
    }
  }, [connection.status, isSuperAdmin, selectedOrgId, user]);

  React.useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  async function handleJoinByCode(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase) return;
    const trimmed = joinCode.trim();
    if (!trimmed) return;
    setJoinError(null);
    setJoinBusy(true);
    try {
      const { data, error } = await supabase.rpc('join_with_access', {
        p_code: trimmed,
        p_token: null,
      });
      if (error || !data || data.length === 0) {
        setJoinError(error?.message ?? 'הקוד לא נמצא. בדוק שהזנת קוד תקין.');
        return;
      }
      const res = data[0];
      if (res.target_type === 'event_manager') {
        navigate(`/events/${res.event_id}/manage`);
      } else if (res.table_id) {
        navigate(`/tables/${res.table_id}`);
      } else {
        navigate(`/events/${res.event_id}/lobby`);
      }
    } finally {
      setJoinBusy(false);
    }
  }

  async function handleCreateOrganization(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !user || !newOrgName.trim()) return;
    setAdminError(null);
    setOrgBusy(true);
    try {
      const { data, error } = await supabase
        .from('organizations')
        .insert({
          name: newOrgName.trim(),
          notes: newOrgNotes.trim() || null,
          created_by: user.id,
        })
        .select('*')
        .single();

      if (error) {
        setAdminError(error.message);
        return;
      }
      setNewOrgName('');
      setNewOrgNotes('');
      if (data) {
        setSelectedOrgId(data.id);
      }
      await loadDashboardData();
    } finally {
      setOrgBusy(false);
    }
  }

  async function handleSaveOrganization(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !isSuperAdmin || !editingOrganization?.name.trim()) return;
    setAdminError(null);
    setOrgBusy(true);
    try {
      const { error } = await supabase
        .from('organizations')
        .update({ name: editingOrganization.name.trim(), notes: editingOrganization.notes?.trim() || null })
        .eq('id', editingOrganization.id);
      if (error) {
        setAdminError(error.message);
        return;
      }
      setEditingOrganization(null);
      await loadDashboardData();
    } finally {
      setOrgBusy(false);
    }
  }

  async function handleCreateEvent(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !user) return;
    setAdminError(null);
    if (!selectedOrgId) {
      setAdminError('יש להקים ולבחור ארגון/קהילה לפני יצירת אירוע.');
      return;
    }
    if (!newEventTitle.trim()) {
      setAdminError('יש להזין שם לאירוע.');
      return;
    }

    const tablesCount = Math.min(20, Math.max(1, Number.parseInt(initialTablesCount, 10) || 4));
    setEventBusy(true);
    try {
      const { data: createdEvent, error: evErr } = await supabase
        .from('events')
        .insert({
          organization_id: selectedOrgId,
          title: newEventTitle.trim(),
          event_date: newEventDate,
          status: 'active',
          votes_per_participant: 7,
          advancing_goals_per_group: 10,
          participant_lobby_code: generateEventCode('EV'),
          manager_join_code: generateEventCode('MGR'),
          created_by: user.id,
        })
        .select('id')
        .single();

      if (evErr || !createdEvent) {
        setAdminError(evErr?.message ?? 'שגיאה ביצירת האירוע.');
        return;
      }

      const tableRows = Array.from({ length: tablesCount }, (_, index) => {
        const num = index + 1;
        const codes = generateTableCodes(num);
        return {
          event_id: createdEvent.id,
          table_number: num,
          name: `שולחן ${num}`,
          participant_join_code: codes.participantJoinCode,
          facilitator_join_code: codes.facilitatorJoinCode,
        };
      });

      const { error: tblErr } = await supabase.from('event_tables').insert(tableRows);
      if (tblErr) {
        setAdminError(tblErr.message);
        return;
      }

      setNewEventTitle('');
      await loadDashboardData();
      navigate(`/events/${createdEvent.id}/manage`);
    } finally {
      setEventBusy(false);
    }
  }

  async function handleToggleUserSystemRole(targetProfile: ProfileRow) {
    if (!supabase || !user || targetProfile.id === user.id) return;
    const nextRole = targetProfile.system_role === 'super_admin' ? 'member' : 'super_admin';
    await supabase
      .from('profiles')
      .update({ system_role: nextRole })
      .eq('id', targetProfile.id);
    await loadDashboardData();
  }

  async function copyMigrationSql() {
    await navigator.clipboard.writeText(MIGRATION_0002_SQL);
    setSqlCopied(true);
    setTimeout(() => setSqlCopied(false), 3000);
  }

  const filteredEvents = allEvents.filter((ev) => {
    if (filterOrgId !== 'all' && ev.organization_id !== filterOrgId) return false;
    if (filterStatus !== 'all' && ev.status !== filterStatus) return false;
    return true;
  });

  const orgMap = new Map(organizations.map((o) => [o.id, o.name]));

  if (loading) {
    return (
      <Card>
        <CardContent className="p-6 text-center text-sm text-ink-secondary">
          טוען נתוני מערכת...
        </CardContent>
      </Card>
    );
  }

  if (!user) {
    return (
      <div className="py-5 sm:py-10">
        <AuthCard description="יעדים קהילתיים עוזרת לקהילות לאסוף יעדים באירועים, לאחד רעיונות בקבוצות, לדרג אותם ולשמור את תוצרי האירוע." />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* התראת עדכון סכמת SQL במידת הצורך */}
      {connection.status !== 'connected' ? (
        <Card className="border-warning-border bg-warning-soft">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-5 w-5 text-warning-ink" strokeWidth={1.75} aria-hidden="true" />
                <CardTitle>נדרשת השלמת הגדרת בסיס הנתונים (Migration 0002)</CardTitle>
              </div>
              <Button
                variant="outline"
                size="sm"
                loading={checkingConnection}
                onClick={onRecheckConnection}
              >
                <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>בדיקה חוזרת</span>
              </Button>
            </div>
            <CardDescription className="text-warning-ink">{connection.message}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                void copyMigrationSql();
              }}
            >
              {sqlCopied ? (
                <>
                  <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>סקריפט ה-SQL הועתק ללוח</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>העתק סקריפט SQL (Migration 0002)</span>
                </>
              )}
            </Button>
            <span className="text-sm text-warning-ink">
              הדבק והרץ ב-Supabase SQL Editor ולאחר מכן לחץ על &quot;בדיקה חוזרת&quot;.
            </span>
          </CardContent>
        </Card>
      ) : null}

      {/* כניסה מהירה באמצעות קוד שולחן / קוד מנחה / קוד אירוע */}
      {connection.status === 'connected' ? (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-action-primary" strokeWidth={1.75} aria-hidden="true" />
              <CardTitle>הצטרפות באמצעות קוד גישה</CardTitle>
            </div>
            <CardDescription>
              הזן את הקוד שקיבלת להצטרפות לאירוע או לשולחן.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <form onSubmit={handleJoinByCode} className="flex flex-col gap-2 sm:flex-row">
              <div className="flex-1">
                <Input
                  dir="ltr"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="T1-A4K"
                  aria-label="קוד גישה לשולחן או לאירוע"
                />
              </div>
              <Button type="submit" loading={joinBusy} disabled={!joinCode.trim()}>
                <span>הצטרף</span>
                <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
              </Button>
            </form>
            {joinError ? <p className="text-sm text-danger-ink">{joinError}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {/* האירועים והשולחנות שלי (עבור משתתפים, מנחי שולחן ומנהלי אירוע) */}
      {connection.status === 'connected' && myParticipations.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-ink-primary">האירועים והשולחנות שלי</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {myParticipations.map((item) => {
              const statusMeta = STATUS_LABELS[item.event.status];
              return (
                <Card key={item.event.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between">
                      <div>
                        <div className="text-xs text-ink-secondary">{item.organizationName}</div>
                        <div className="text-base font-semibold text-ink-primary">
                          {item.event.title}
                        </div>
                        <div className="mt-0.5 text-xs text-ink-secondary">{item.event.event_date}</div>
                      </div>
                      <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {item.isManager ? (
                        <Button
                          size="sm"
                          onClick={() => navigate(`/events/${item.event.id}/manage`)}
                        >
                          ניהול אירוע ושלב 4
                        </Button>
                      ) : null}

                      {item.tableId && item.event.status !== 'locked' ? (
                        <Button
                          size="sm"
                          variant={item.isManager ? 'outline' : 'primary'}
                          onClick={() => navigate(`/tables/${item.tableId}`)}
                        >
                          {item.tableRole === 'facilitator'
                            ? `הנחיית ${item.tableName}`
                            : `כניסה ל-${item.tableName}`}
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant={item.isManager ? 'outline' : 'primary'}
                          onClick={() => navigate(`/events/${item.event.id}/lobby`)}
                        >
                          {item.event.status === 'locked' ? 'צפייה בתוצאות האירוע' : 'בדיקת שיבוץ לשולחן'}
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* אזור מנהל מערכת: הקמת ארגונים, פתיחת אירועים ומאגר ידע רב-שנתי */}
      {connection.status === 'connected' && isSuperAdmin ? (
        <div className="space-y-5 border-t border-border-subtle pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-ink-primary">
              ניהול מערכת: ארגונים, הקמת אירועים ומאגר הידע
            </h2>
            <StatusBadge tone="primary">הרשאת מנהל מערכת</StatusBadge>
          </div>

          {adminError ? (
            <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-danger-ink">
              {adminError}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* הקמת ארגון / קהילה */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-action-primary" strokeWidth={1.75} aria-hidden="true" />
                  <CardTitle>הקמת ארגון או קהילה</CardTitle>
                </div>
                <CardDescription>
                  כל אירוע משויך לארגון לצורך שימור ידע רב-שנתי וצפייה עתידית.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateOrganization} className="space-y-3">
                  <div className="space-y-1">
                    <label className="block text-sm font-medium text-ink-primary">שם הארגון / הקהילה</label>
                    <Input
                      value={newOrgName}
                      onChange={(e) => setNewOrgName(e.target.value)}
                      placeholder="למשל: קהילת מגוון"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-sm font-medium text-ink-primary">
                      הערות רקע (אופציונלי)
                    </label>
                    <Input
                      value={newOrgNotes}
                      onChange={(e) => setNewOrgNotes(e.target.value)}
                      placeholder="פרטי ליווי או אנשי קשר"
                    />
                  </div>
                  <Button type="submit" loading={orgBusy} disabled={!newOrgName.trim()}>
                    <Plus className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                    <span>הקם ארגון</span>
                  </Button>
                </form>
              </CardContent>
            </Card>

            {/* פתיחת אירוע חדש לארגון */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <FolderPlus className="h-5 w-5 text-action-primary" strokeWidth={1.75} aria-hidden="true" />
                  <CardTitle>פתיחת אירוע חדש לארגון</CardTitle>
                </div>
                <CardDescription>
                  יוצר את האירוע ומפיק אוטומטית את כל השולחנות, הקודים וקישורי ה-QR.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateEvent} className="space-y-3">
                  <div className="space-y-1">
                    <label className="block text-sm font-medium text-ink-primary">ארגון משויך</label>
                    <select
                      value={selectedOrgId}
                      onChange={(e) => setSelectedOrgId(e.target.value)}
                      className="h-10 w-full rounded-lg border border-border-subtle bg-surface px-3 text-sm text-ink-primary"
                    >
                      {organizations.length === 0 ? (
                        <option value="">הקם ארגון תחילה</option>
                      ) : (
                        organizations.map((org) => (
                          <option key={org.id} value={org.id}>
                            {org.name}
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-sm font-medium text-ink-primary">שם האירוע</label>
                    <Input
                      value={newEventTitle}
                      onChange={(e) => setNewEventTitle(e.target.value)}
                      placeholder="למשל: מפגש בחירת יעדים 2026"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-ink-primary">תאריך האירוע</label>
                      <Input
                        type="date"
                        dir="ltr"
                        value={newEventDate}
                        onChange={(e) => setNewEventDate(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-sm font-medium text-ink-primary">כמות שולחנות</label>
                      <Input
                        type="number"
                        min={1}
                        max={20}
                        dir="ltr"
                        value={initialTablesCount}
                        onChange={(e) => setInitialTablesCount(e.target.value)}
                      />
                    </div>
                  </div>

                  <Button
                    type="submit"
                    loading={eventBusy}
                    disabled={!selectedOrgId || !newEventTitle.trim()}
                  >
                    <Calendar className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                    <span>צור אירוע ופתח לניהול</span>
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>כל הארגונים ({organizations.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {organizations.map((org) => (
                <div key={org.id} className="rounded-lg border border-border-subtle p-3">
                  {editingOrganization?.id === org.id ? (
                    <form className="space-y-2" onSubmit={handleSaveOrganization}>
                      <Input
                        aria-label="שם הארגון"
                        value={editingOrganization.name}
                        onChange={(e) => setEditingOrganization({ ...editingOrganization, name: e.target.value })}
                      />
                      <Input
                        aria-label="הערות על הארגון"
                        value={editingOrganization.notes ?? ''}
                        onChange={(e) => setEditingOrganization({ ...editingOrganization, notes: e.target.value })}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button type="submit" size="sm" loading={orgBusy} disabled={!editingOrganization.name.trim()}>
                          שמור שינויים
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => setEditingOrganization(null)}>ביטול</Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium">{org.name}</p>
                        {org.notes ? <p className="text-sm text-ink-secondary">{org.notes}</p> : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => setEditingOrganization(org)}>ערוך ארגון</Button>
                        <Button size="sm" variant="outline" onClick={() => {
                          setFilterOrgId(org.id);
                          setFilterStatus('all');
                          document.getElementById('event-catalog')?.scrollIntoView({ block: 'start' });
                        }}>
                          כל אירועי הארגון ({allEvents.filter((ev) => ev.organization_id === org.id).length})
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {!dataLoading && organizations.length === 0 ? (
                <p className="text-sm text-ink-secondary">עדיין לא הוקמו ארגונים.</p>
              ) : null}
            </CardContent>
          </Card>

          {/* מאגר האירועים והידע הארגוני */}
          <Card id="event-catalog">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>מאגר האירועים ושימור הידע ({filteredEvents.length})</CardTitle>
                  <CardDescription>
                    צפייה, ניהול שולחנות, הפקת דפי QR, איחוד בין-קבוצתי וייצוא לאקסל.
                  </CardDescription>
                </div>

                <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:max-w-full">
                  <select
                    value={filterOrgId}
                    onChange={(e) => setFilterOrgId(e.target.value)}
                    className="min-h-11 w-full min-w-0 rounded-lg border border-border-subtle bg-surface px-2.5 text-[16px] text-ink-primary sm:w-auto"
                    aria-label="סינון לפי ארגון"
                  >
                    <option value="all">כל הארגונים</option>
                    {organizations.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="min-h-11 w-full min-w-0 rounded-lg border border-border-subtle bg-surface px-2.5 text-[16px] text-ink-primary sm:w-auto"
                    aria-label="סינון לפי סטטוס"
                  >
                    <option value="all">כל הסטטוסים</option>
                    <option value="active">פעיל</option>
                    <option value="draft">טיוטה</option>
                    <option value="locked">הסתיים · התוצאות פורסמו</option>
                  </select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {dataLoading ? (
                <p className="text-sm text-ink-secondary">טוען אירועים...</p>
              ) : filteredEvents.length === 0 ? (
                <EmptyState
                  icon={<Calendar className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
                  title="אין אירועים מתאימים לתצוגה"
                  description="הקם ארגון ופתח אירוע חדש למעלה כדי להתחיל."
                />
              ) : (
                filteredEvents.map((ev) => {
                  const statusMeta = STATUS_LABELS[ev.status];
                  return (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface px-4 py-3"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[15px] font-medium text-ink-primary">{ev.title}</span>
                          <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                        </div>
                        <div className="text-xs text-ink-secondary">
                          {orgMap.get(ev.organization_id) ?? 'ארגון'} • {ev.event_date} • קוד הצטרפות:{' '}
                          <span dir="ltr" className="font-mono font-medium text-ink-primary">
                            {ev.participant_lobby_code}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => navigate(`/events/${ev.id}/print-qr`)}
                        >
                          דף QR להדפסה
                        </Button>
                        <Button size="sm" onClick={() => navigate(`/events/${ev.id}/manage`)}>
                          ניהול אירוע ושולחנות
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {/* ניהול משתמשי מערכת */}
          {allProfiles.length > 0 ? (
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-action-primary" strokeWidth={1.75} aria-hidden="true" />
                  <CardTitle>משתמשי מערכת רשומים ({allProfiles.length})</CardTitle>
                </div>
                <CardDescription>
                  הגדרת הרשאות מנהל מערכת למשתמשים עם חשבון קבוע.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {allProfiles.map((pr) => (
                  <div
                    key={pr.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle px-3.5 py-2.5"
                  >
                    <div>
                      <div className="text-sm font-medium text-ink-primary">{pr.display_name_he}</div>
                      <div className="text-xs text-ink-secondary" dir="ltr">
                        {pr.email ?? 'משתתף כניסה מהירה'}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={pr.system_role === 'super_admin' ? 'primary' : 'neutral'}>
                        {pr.system_role === 'super_admin' ? 'מנהל מערכת' : 'חבר קהילה'}
                      </StatusBadge>
                      {pr.email && pr.id !== user.id ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            void handleToggleUserSystemRole(pr);
                          }}
                        >
                          {pr.system_role === 'super_admin' ? 'הורד להרשאת חבר' : 'מנה כמנהל מערכת'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* הודעת המתנה אם למשתמש עדיין אין אירועים */}
      {connection.status === 'connected' &&
      !isSuperAdmin &&
      myParticipations.length === 0 &&
      !dataLoading ? (
        <EmptyState
          icon={<Users className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
          title="עדיין לא הצטרפת לאירוע"
          description="הזן למעלה קוד שולחן או קוד אירוע שקיבלת מהמנחה, או סרוק את קוד ה-QR שעל השולחן."
        />
      ) : null}
    </div>
  );
}
