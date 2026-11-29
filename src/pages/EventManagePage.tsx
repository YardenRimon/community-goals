import * as React from 'react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import * as Tabs from '@radix-ui/react-tabs';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  CopyCheck,
  Download,
  GitMerge,
  Layers,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Save,
  Search,
  Settings,
  Shield,
  Trash2,
  Undo2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { AccessShareModal } from '@/components/shared/AccessShareModal';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CompactGoalRow,
  EmptyState,
  InfoPopover,
  Input,
  StatusBadge,
  Textarea,
} from '@/components/ui';
import { useAuth, type ProfileRow } from '@/lib/authContext';
import { buildJoinUrl, generateTableCodes } from '@/lib/codes';
import { exportEventResultsToExcel } from '@/lib/exportExcel';
import {
  computeInterGroupMetrics,
  rankGroupGoals,
  type Stage4GroupGoalInput,
} from '@/lib/scoring';
import { supabase } from '@/lib/supabase';
import type { Database, EventStatus, TableRole } from '@/types/database';

type EventRow = Database['public']['Tables']['events']['Row'];
type TableRow = Database['public']['Tables']['event_tables']['Row'];
type ParticipantRow = Database['public']['Tables']['event_participants']['Row'];
type ManagerRow = Database['public']['Tables']['event_managers']['Row'];
type GroupGoalRow = Database['public']['Tables']['group_unified_goals']['Row'];
type PersonalGoalRow = Database['public']['Tables']['personal_goals']['Row'];
type VoteRow = Database['public']['Tables']['group_votes']['Row'];
type InterGoalRow = Database['public']['Tables']['inter_group_unified_goals']['Row'];

interface ShareModalState {
  title: string;
  subtitle: string;
  code: string;
  joinUrl: string;
  roleLabel: string;
}

const settingKeys = [
  'title', 'event_date', 'status', 'stage1_prompt', 'votes_per_participant',
  'advancing_goals_per_group', 'allow_quick_join', 'allow_participant_table_switch',
] as const;

type EventSettings = Pick<EventRow, (typeof settingKeys)[number]>;
type SettingsForm = Omit<EventSettings, 'votes_per_participant' | 'advancing_goals_per_group'> & {
  votes_per_participant: string;
  advancing_goals_per_group: string;
};

export function EventManagePage() {
  const { eventId } = useParams();
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <p role="status">בודק התחברות...</p>;
  if (!user) return <Navigate to={'/sign-in?' + new URLSearchParams({ next: location.pathname })} replace />;
  return <EventManage key={JSON.stringify([eventId, user?.id])} />;
}

function EventManage() {
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();
  const { user, profile, loading: authLoading } = useAuth();

  const [activeTab, setActiveTab] = React.useState<'tables' | 'participants' | 'stage4' | 'settings'>('tables');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);

  const [eventRow, setEventRow] = React.useState<EventRow | null>(null);
  const [orgName, setOrgName] = React.useState('');
  const [tables, setTables] = React.useState<TableRow[]>([]);
  const [participants, setParticipants] = React.useState<ParticipantRow[]>([]);
  const [managers, setManagers] = React.useState<ManagerRow[]>([]);
  const [profilesById, setProfilesById] = React.useState<Record<string, ProfileRow>>({});
  const [groupGoals, setGroupGoals] = React.useState<GroupGoalRow[]>([]);
  const [visiblePersonalGoals, setVisiblePersonalGoals] = React.useState<PersonalGoalRow[]>([]);
  const [votes, setVotes] = React.useState<VoteRow[]>([]);
  const [interGoals, setInterGoals] = React.useState<InterGoalRow[]>([]);

  const [isEventManager, setIsEventManager] = React.useState(false);
  const [isTableFacilitator, setIsTableFacilitator] = React.useState(false);

  const [shareModal, setShareModal] = React.useState<ShareModalState | null>(null);
  const [busy, setBusy] = React.useState(false);

  // Add Table & Rename
  const [newTableName, setNewTableName] = React.useState('');
  const [editingTableId, setEditingTableId] = React.useState<string | null>(null);
  const [editingTableName, setEditingTableName] = React.useState('');

  // Participants & Managers
  const [manualTableId, setManualTableId] = React.useState('');
  const [manualName, setManualName] = React.useState('');
  const [editingManualParticipant, setEditingManualParticipant] = React.useState<{ id: string; name: string } | null>(null);
  const [inviteManagerEmail, setInviteManagerEmail] = React.useState('');

  // Stage 4 Merge
  const [stage4Search, setStage4Search] = React.useState('');
  const [stage4TableFilter, setStage4TableFilter] = React.useState('all');
  const [stage4TitleInput, setStage4TitleInput] = React.useState('');
  const [editingInterId, setEditingInterId] = React.useState<string | null>(null);
  const [editingInterTitle, setEditingInterTitle] = React.useState('');

  // Event Settings
  const [settingsDraft, setSettingsDraft] = React.useState<Partial<SettingsForm>>({});
  const [settingsBaseline, setSettingsBaseline] = React.useState<EventSettings | null>(null);
  const [savingSettings, setSavingSettings] = React.useState(false);
  const [settingsError, setSettingsError] = React.useState<string | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const loadSequence = React.useRef(0);

  function changeSetting<K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) {
    if (eventRow) {
      setSettingsBaseline((baseline) => ({
        ...eventRow,
        ...baseline,
        [key]: key in settingsDraft && baseline ? baseline[key] : eventRow[key],
      }));
    }
    setSettingsDraft((draft) => ({ ...draft, [key]: value }));
  }

  const isSuperAdmin = profile?.system_role === 'super_admin';
  const canManageEvent = isSuperAdmin || isEventManager;
  const canAccessStage4 = canManageEvent || isTableFacilitator;

  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }

  const loadAll = React.useCallback(async () => {
    if (!supabase || !eventId || !user) return;
    const request = ++loadSequence.current;

    try {
      const [
        { data: ev, error: evErr },
        { data: tbls, error: tblsError },
        { data: parts, error: partsError },
        { data: mgrs, error: mgrsError },
        { data: gGoals, error: gGoalsError },
        { data: pGoals, error: pGoalsError },
        { data: vts, error: vtsError },
        { data: iGoals, error: iGoalsError },
      ] = await Promise.all([
        supabase.rpc('read_events', { p_event_id: eventId }).maybeSingle(),
        supabase
          .rpc('read_event_tables', { p_event_id: eventId })
          .order('table_number', { ascending: true }),
        supabase
          .from('event_participants')
          .select('*')
          .eq('event_id', eventId)
          .order('joined_at', { ascending: true }),
        supabase.from('event_managers').select('*').eq('event_id', eventId),
        supabase.from('group_unified_goals').select('*').eq('event_id', eventId),
        supabase
          .from('personal_goals')
          .select('*')
          .eq('event_id', eventId)
          .in('box_state', ['proposal', 'unified']),
        supabase.from('group_votes').select('*').eq('event_id', eventId),
        supabase.from('inter_group_unified_goals').select('*').eq('event_id', eventId),
      ]);

      if (request !== loadSequence.current) return;
      const readError = evErr ?? tblsError ?? partsError ?? mgrsError ?? gGoalsError ?? pGoalsError ?? vtsError ?? iGoalsError;
      if (readError) throw readError;
      if (!ev) {
        setEventRow(null);
        setLoadError(null);
        return;
      }

      const { data: orgRow, error: orgError } = await supabase
        .from('organizations')
        .select('name')
        .eq('id', ev.organization_id)
        .maybeSingle();
      if (orgError) throw orgError;

      const tableList = tbls ?? [];
      const partList = parts ?? [];
      const mgrList = mgrs ?? [];

      const userEmailLower = (profile?.email ?? user.email ?? '').trim().toLowerCase();
      const userIsMgr = mgrList.some(
        (m) =>
          m.user_id === user.id ||
          (m.invited_email && m.invited_email.trim().toLowerCase() === userEmailLower),
      );
      const userIsFac = partList.some(
        (p) => p.user_id === user.id && p.table_role === 'facilitator',
      );
      const userIds = Array.from(
        new Set(
          [
            ...partList.map((p) => p.user_id),
            ...mgrList.map((m) => m.user_id),
          ].filter((id): id is string => Boolean(id)),
        ),
      );

      const profileMap: Record<string, ProfileRow> = {};
      if (userIds.length > 0) {
        const { data: profs, error } = await supabase
          .from('profiles')
          .select('*')
          .in('id', userIds);
        if (error) throw error;
        for (const person of profs ?? []) profileMap[person.id] = person;
      }
      if (request !== loadSequence.current) return;

      setLoadError(null);
      setOrgName(orgRow?.name ?? 'קהילה');
      setEventRow(ev);
      setTables(tableList);
      setManualTableId((current) => tableList.some((table) => table.id === current) ? current : tableList[0]?.id ?? '');
      setParticipants(partList);
      setManagers(mgrList);
      setIsEventManager(userIsMgr);
      setIsTableFacilitator(userIsFac);
      if (!isSuperAdmin && !userIsMgr && userIsFac) setActiveTab('stage4');
      setProfilesById(profileMap);

      setGroupGoals(gGoals ?? []);
      setVisiblePersonalGoals(pGoals ?? []);
      setVotes(vts ?? []);
      setInterGoals(iGoals ?? []);
    } catch {
      if (request === loadSequence.current) setLoadError('לא הצלחנו לעדכן את נתוני האירוע. אפשר לנסות שוב.');
    } finally {
      if (request === loadSequence.current) setLoading(false);
    }
  }, [eventId, isSuperAdmin, profile?.email, user]);

  React.useEffect(() => {
    if (!authLoading && user) {
      void loadAll();
    }
    return () => { loadSequence.current++; };
  }, [authLoading, loadAll, user]);

  React.useEffect(() => {
    if (!supabase || !eventId || !user) return;
    const channel = supabase
      .channel(`manage-event-${eventId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'events', filter: `id=eq.${eventId}` },
        () => void loadAll(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'event_tables', filter: `event_id=eq.${eventId}` },
        () => void loadAll(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'event_participants', filter: `event_id=eq.${eventId}` },
        () => void loadAll(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'event_managers', filter: `event_id=eq.${eventId}` },
        () => void loadAll(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'group_unified_goals', filter: `event_id=eq.${eventId}` },
        () => void loadAll(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'inter_group_unified_goals', filter: `event_id=eq.${eventId}` },
        () => void loadAll(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'group_votes', filter: `event_id=eq.${eventId}` },
        () => void loadAll(),
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [eventId, loadAll, user]);

  function getParticipantDisplayName(part: ParticipantRow): string {
    if (part.manual_display_name) return part.manual_display_name;
    if (part.user_id && profilesById[part.user_id]) {
      return profilesById[part.user_id].display_name_he;
    }
    return 'משתתף';
  }

  // Table CRUD
  async function handleAddTable(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !eventRow) return;
    setBusy(true);
    try {
      const nextNum =
        tables.length > 0 ? Math.max(...tables.map((t) => t.table_number)) + 1 : 1;
      const codes = generateTableCodes(nextNum);
      const { error } = await supabase.from('event_tables').insert({
        event_id: eventRow.id,
        table_number: nextNum,
        name: newTableName.trim() || `שולחן ${nextNum}`,
        participant_join_code: codes.participantJoinCode,
        facilitator_join_code: codes.facilitatorJoinCode,
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setNewTableName('');
      showToast(`נוסף שולחן ${nextNum}`);
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTableRename(tableId: string) {
    if (!supabase || !editingTableName.trim()) return;
    setErrorMsg(null);
    setToastMsg(null);
    const { data, error } = await supabase
      .from('event_tables')
      .update({ name: editingTableName.trim() })
      .eq('id', tableId).select('id').maybeSingle();
    if (error || !data) {
      setErrorMsg('לא הצלחנו לשנות את שם השולחן. אפשר לנסות שוב.');
      return;
    }
    setEditingTableId(null);
    await loadAll();
  }

  async function handleSaveManualParticipantName(event: React.FormEvent) {
    event.preventDefault();
    const name = editingManualParticipant?.name.trim();
    if (!supabase || !eventId || !editingManualParticipant || !name) return;
    const { error } = await supabase
      .from('event_participants')
      .update({ manual_display_name: name })
      .eq('event_id', eventId)
      .eq('id', editingManualParticipant.id)
      .is('user_id', null)
      .select('id')
      .single();
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setEditingManualParticipant(null);
    showToast('שם המשתתף עודכן');
    await loadAll();
  }

  async function handleDeleteTable(table: TableRow) {
    if (!supabase) return;
    const hasMembers = participants.some((p) => p.table_id === table.id);
    if (hasMembers) {
      setErrorMsg('לא ניתן למחוק שולחן שיש בו משתתפים משובצים. העבר אותם לשולחן אחר תחילה.');
      return;
    }
    setErrorMsg(null);
    setToastMsg(null);
    const { data, error } = await supabase.from('event_tables').delete().eq('id', table.id).select('id').maybeSingle();
    if (error || !data) {
      setErrorMsg('לא הצלחנו למחוק את השולחן. אפשר לנסות שוב.');
      return;
    }
    showToast(`${table.name} נמחק`);
    await loadAll();
  }

  // Participant & Role management
  async function handleAssignParticipantTable(participantId: string, nextTableId: string) {
    if (!supabase) return;
    setErrorMsg(null);
    setToastMsg(null);
    const { data, error } = await supabase
      .from('event_participants')
      .update({
        table_id: nextTableId || null,
        table_role: nextTableId ? undefined : 'participant',
      })
      .eq('id', participantId).select('id').maybeSingle();
    if (error || !data) {
      setErrorMsg('לא הצלחנו לעדכן את השיוך לשולחן. אפשר לנסות שוב.');
      return;
    }
    showToast('שיוך המשתתף לשולחן עודכן');
    await loadAll();
  }

  async function handleToggleParticipantRole(part: ParticipantRow) {
    if (!supabase || !part.table_id) return;
    const nextRole: TableRole = part.table_role === 'facilitator' ? 'participant' : 'facilitator';
    setErrorMsg(null);
    setToastMsg(null);
    const { data, error } = await supabase
      .from('event_participants')
      .update({ table_role: nextRole })
      .eq('id', part.id).select('id').maybeSingle();
    if (error || !data) {
      setErrorMsg('לא הצלחנו לעדכן את תפקיד המשתתף. אפשר לנסות שוב.');
      return;
    }
    showToast(
      `${getParticipantDisplayName(part)} הוגדר כ-${nextRole === 'facilitator' ? 'מנחה שולחן' : 'משתתף'}`,
    );
    await loadAll();
  }

  async function handleAddManualParticipant(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !eventRow || !manualTableId || !manualName.trim()) return;
    setBusy(true);
    try {
      const tableMembers = participants.filter((p) => p.table_id === manualTableId);
      const nextTurn =
        tableMembers.length > 0 ? Math.max(...tableMembers.map((p) => p.turn_order)) + 1 : 1;
      const { error } = await supabase.from('event_participants').insert({
        event_id: eventRow.id,
        table_id: manualTableId,
        manual_display_name: manualName.trim(),
        table_role: 'participant',
        turn_order: nextTurn,
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setManualName('');
      showToast('המשתתף הידני נוסף לשולחן');
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleInviteEventManager(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !eventRow || !user || !inviteManagerEmail.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const cleanEmail = inviteManagerEmail.trim().toLowerCase();
      const { data: matchedProfile } = await supabase
        .from('profiles')
        .select('id')
        .ilike('email', cleanEmail)
        .maybeSingle();

      const { error } = await supabase.from('event_managers').insert({
        event_id: eventRow.id,
        user_id: matchedProfile?.id ?? null,
        invited_email: cleanEmail,
        added_by: user.id,
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setInviteManagerEmail('');
      showToast(`נוספה הרשאת מנהל אירוע עבור ${cleanEmail}`);
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveEventManager(managerId: string) {
    if (!supabase) return;
    setErrorMsg(null);
    setToastMsg(null);
    const { data, error } = await supabase.from('event_managers').delete().eq('id', managerId).select('id').maybeSingle();
    if (error || !data) {
      setErrorMsg('לא הצלחנו להסיר את הרשאת מנהל האירוע. אפשר לנסות שוב.');
      return;
    }
    showToast('הרשאת מנהל האירוע הוסרה');
    await loadAll();
  }

  // Stage 4 Actions
  async function handleSetGroupGoalStage4State(
    goalId: string,
    state: 'unassigned' | 'proposal' | 'unified',
    interGroupId: string | null,
  ) {
    if (!supabase) return;
    const targetGoal = groupGoals.find((g) => g.id === goalId);
    const oldInterId = targetGoal?.inter_group_unified_goal_id ?? null;

    await supabase
      .from('group_unified_goals')
      .update({
        stage4_box_state: state,
        inter_group_unified_goal_id: interGroupId,
      })
      .eq('id', goalId);

    if (state === 'proposal' && targetGoal && !stage4TitleInput.trim()) {
      setStage4TitleInput(targetGoal.title);
    }

    // אם היעד הוסר מתיבת יעד אחוד סופית ולא נותרו בה יעדים – ננקה תיבה ריקה
    if (oldInterId && oldInterId !== interGroupId) {
      const remaining = groupGoals.filter(
        (g) => g.id !== goalId && g.inter_group_unified_goal_id === oldInterId,
      );
      if (remaining.length === 0) {
        await supabase.from('inter_group_unified_goals').delete().eq('id', oldInterId);
      }
    }

    await loadAll();
  }

  async function handleSaveStage4UnifiedGoal(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !eventRow) return;
    const proposalGoals = groupGoals.filter(
      (g) => g.advances_to_stage4 && g.stage4_box_state === 'proposal',
    );
    if (proposalGoals.length === 0) {
      setErrorMsg('בחר לפחות יעד קבוצתי אחד לתיבת ההצעה לאיחוד.');
      return;
    }
    const finalTitle = stage4TitleInput.trim() || proposalGoals[0].title;
    setBusy(true);
    try {
      const nextSort =
        interGoals.length > 0
          ? Math.max(...interGoals.map((ig) => ig.manual_sort_order ?? 0)) + 1
          : 1;

      const { data: createdInter, error } = await supabase
        .from('inter_group_unified_goals')
        .insert({
          event_id: eventRow.id,
          title: finalTitle,
          manual_sort_order: nextSort,
        })
        .select('*')
        .single();

      if (error || !createdInter) {
        setErrorMsg(error?.message ?? 'שגיאה בשמירת יעד אחוד.');
        return;
      }

      const ids = proposalGoals.map((g) => g.id);
      const { data: linked, error: linkError } = await supabase
        .from('group_unified_goals')
        .update({
          stage4_box_state: 'unified',
          inter_group_unified_goal_id: createdInter.id,
        })
        .in('id', ids)
        .eq('event_id', eventRow.id)
        .eq('stage4_box_state', 'proposal')
        .select('id');
      if (linkError || linked.length !== ids.length) {
        setErrorMsg('לא הצלחנו לקשר את כל היעדים לתיבה החדשה. בדוק את התוצר ואת תיבת ההצעה לפני ניסיון נוסף.');
        await loadAll();
        return;
      }


      setStage4TitleInput('');
      showToast('נשמר יעד אחוד בין-קבוצתי חדש בתוצר הסופי');
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveInterTitle(interId: string) {
    if (!supabase || !editingInterTitle.trim()) return;
    setErrorMsg(null);
    setToastMsg(null);
    const { data, error } = await supabase
      .from('inter_group_unified_goals')
      .update({ title: editingInterTitle.trim() })
      .eq('id', interId).select('id').maybeSingle();
    if (error || !data) {
      setErrorMsg('לא הצלחנו לשנות את כותרת היעד. אפשר לנסות שוב.');
      return;
    }
    setEditingInterId(null);
    await loadAll();
  }

  async function handleMoveInterOrder(
    computedList: ReturnType<typeof computeInterGroupMetrics>,
    index: number,
    direction: -1 | 1,
  ) {
    if (!supabase) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= computedList.length) return;
    const reordered = computedList.slice();
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);

    await Promise.all(
      reordered.map((item, idx) =>
        supabase!
          .from('inter_group_unified_goals')
          .update({ manual_sort_order: idx + 1 })
          .eq('id', item.id),
      ),
    );
    await loadAll();
  }

  async function handleSaveSettings(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !eventRow || !settingsBaseline || savingSettings) return;

    const editedKeys = settingKeys.filter((key) => key in settingsDraft);
    if (editedKeys.length === 0) return;
    const updates: Partial<EventSettings> = {
      ...settingsDraft,
      votes_per_participant: settingsDraft.votes_per_participant === undefined
        ? undefined
        : Number(settingsDraft.votes_per_participant),
      advancing_goals_per_group: settingsDraft.advancing_goals_per_group === undefined
        ? undefined
        : Number(settingsDraft.advancing_goals_per_group),
      title: settingsDraft.title?.trim(),
      stage1_prompt: settingsDraft.stage1_prompt?.trim(),
    };
    if (updates.title === '' || updates.stage1_prompt === '' || updates.event_date === '') {
      setSettingsError('יש למלא שם אירוע, תאריך והנחיית כתיבה.');
      return;
    }
    const expected = Object.fromEntries(editedKeys.map((key) => [key, settingsBaseline[key]]));
    setSavingSettings(true);
    setSettingsError(null);
    try {
      const { data, error } = await supabase
        .from('events')
        .update(updates)
        .eq('id', eventRow.id)
        .match(expected)
        .select('id')
        .maybeSingle();

      if (error || !data) {
        setSettingsError(error
          ? 'לא הצלחנו לשמור את ההגדרות. השינויים נשארו בטופס.'
          : 'הערכים השתנו מאז תחילת העריכה או שאין הרשאה לשמור. אפשר לרענן את נתוני השרת ולבדוק שוב.');
        if (!error) await loadAll();
        return;
      }
      showToast('הגדרות האירוע נשמרו');
      loadSequence.current++;
      setEventRow((current) => current ? { ...current, ...Object.fromEntries(
        editedKeys.map((key) => [key, updates[key]]),
      ) } : current);
      setSettingsDraft({});
      setSettingsBaseline(null);
      await loadAll();
    } finally {
      setSavingSettings(false);
    }
  }

  if ((loading && user) || authLoading) {
    return (
      <Card>
        <CardContent className="p-6 text-center text-sm text-ink-secondary">
          טוען את מרכז ניהול האירוע...
        </CardContent>
      </Card>
    );
  }

  if (!eventRow || (!canManageEvent && !canAccessStage4)) {
    return (
      <EmptyState
        action={loadError ? <Button onClick={() => void loadAll()}>נסה שוב</Button> : undefined}
        icon={<Shield className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
        title={loadError ? 'לא ניתן לטעון את האירוע' : 'אין גישה לניהול אירוע זה'}
        description={loadError ?? 'מסך זה פתוח למנהל המערכת, למנהלי האירוע ולמנחי השולחנות.'}
      />
    );
  }

  // Build Stage 4 metrics & Excel export data
  const participantMap = new Map(participants.map((p) => [p.id, p]));
  const tableMap = new Map(tables.map((t) => [t.id, t]));

  const tableVotersTotalMap = new Map<string, number>();
  for (const t of tables) {
    const uniqueVoters = new Set(
      votes.filter((v) => v.table_id === t.id).map((v) => v.voter_participant_id),
    );
    tableVotersTotalMap.set(t.id, uniqueVoters.size);
  }

  const stage4GoalInputs: Stage4GroupGoalInput[] = groupGoals
    .filter((g) => g.advances_to_stage4)
    .map((gg) => {
      const tbl = tableMap.get(gg.table_id);
      const goalVotes = votes.filter((v) => v.group_unified_goal_id === gg.id);
      const pointsEarned = goalVotes.reduce((sum, v) => sum + v.points, 0);
      const authors = Array.from(
        new Set(
          visiblePersonalGoals
            .filter((pg) => pg.group_unified_goal_id === gg.id)
            .map((pg) => {
              const p = participantMap.get(pg.author_participant_id);
              return p ? getParticipantDisplayName(p) : 'משתתף';
            }),
        ),
      );
      const tableGoalsCount = groupGoals.filter((x) => x.table_id === gg.table_id).length;

      return {
        id: gg.id,
        tableId: gg.table_id,
        tableNumber: tbl?.table_number ?? 0,
        tableName: tbl?.name ?? 'שולחן',
        title: gg.title,
        interGroupUnifiedGoalId: gg.inter_group_unified_goal_id,
        pointsEarned,
        votersCount: goalVotes.length,
        tableVotersTotal: tableVotersTotalMap.get(gg.table_id) ?? 0,
        tableMaxPointsPerGoal: Math.min(eventRow.votes_per_participant, Math.max(1, tableGoalsCount)),
        authors,
      };
    });

  const computedInterGoals = computeInterGroupMetrics(
    interGoals.map((ig) => ({
      id: ig.id,
      title: ig.title,
      manualSortOrder: ig.manual_sort_order,
      notes: ig.notes,
    })),
    stage4GoalInputs,
    tables.length,
  );

  const stage4ProposalGoals = groupGoals.filter(
    (g) => g.advances_to_stage4 && g.stage4_box_state === 'proposal',
  );
  const stage4UnassignedGoals = groupGoals.filter((g) => {
    if (!g.advances_to_stage4 || g.stage4_box_state !== 'unassigned') return false;
    if (stage4TableFilter !== 'all' && g.table_id !== stage4TableFilter) return false;
    if (stage4Search.trim()) {
      return g.title.toLowerCase().includes(stage4Search.trim().toLowerCase());
    }
    return true;
  });

  function handleExportExcel() {
    if (!eventRow) return;
    const tableResults = tables.map((tbl) => {
      const tblGoals = groupGoals.filter((g) => g.table_id === tbl.id);
      const maxPts = Math.min(eventRow.votes_per_participant, Math.max(1, tblGoals.length));
      const ranked = rankGroupGoals(
        tblGoals.map((gg) => ({
          id: gg.id,
          tableId: gg.table_id,
          title: gg.title,
          advancesToStage4: gg.advances_to_stage4,
          authors: visiblePersonalGoals
            .filter((pg) => pg.group_unified_goal_id === gg.id)
            .map((pg) => {
              const p = participantMap.get(pg.author_participant_id);
              return {
                participantId: pg.author_participant_id,
                name: p ? getParticipantDisplayName(p) : 'משתתף',
                originalContent: pg.content,
              };
            }),
          votes: votes
            .filter((v) => v.group_unified_goal_id === gg.id)
            .map((v) => {
              const p = participantMap.get(v.voter_participant_id);
              return {
                voterParticipantId: v.voter_participant_id,
                voterName: p ? getParticipantDisplayName(p) : 'משתתף',
                points: v.points,
              };
            }),
        })),
        { maxPointsPerVote: maxPts, advancingLimit: eventRow.advancing_goals_per_group },
      );
      return {
        tableNumber: tbl.table_number,
        tableName: tbl.name,
        rankedGoals: ranked.goals,
        maxPointsPerVote: ranked.maxPointsPerVote,
      };
    });

    const goalTitleMap = new Map(groupGoals.map((g) => [g.id, g.title]));

    exportEventResultsToExcel({
      eventTitle: eventRow.title,
      organizationName: orgName,
      eventDate: eventRow.event_date,
      interGroupGoals: computedInterGoals,
      tableResults,
      voteTransparency: votes.map((v) => {
        const tbl = tableMap.get(v.table_id);
        const voter = participantMap.get(v.voter_participant_id);
        return {
          tableName: tbl?.name ?? 'שולחן',
          goalTitle: goalTitleMap.get(v.group_unified_goal_id) ?? 'יעד',
          voterName: voter ? getParticipantDisplayName(voter) : 'משתתף',
          rankPosition: v.rank_position,
          points: v.points,
        };
      }),
      visiblePersonalGoals: visiblePersonalGoals.map((pg) => {
        const tbl = tableMap.get(pg.table_id);
        const author = participantMap.get(pg.author_participant_id);
        return {
          tableName: tbl?.name ?? 'שולחן',
          unifiedGoalTitle: pg.group_unified_goal_id
            ? (goalTitleMap.get(pg.group_unified_goal_id) ?? '')
            : '',
          authorName: author ? getParticipantDisplayName(author) : 'משתתף',
          content: pg.content,
          boxState: pg.box_state,
        };
      }),
    });
    showToast('קובץ האקסל המלא ירד למחשב שלך');
  }

  const localToday = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const eventDateLocked = eventRow.status === 'locked' || eventRow.event_date < localToday;

  const lobbyParticipants = participants.filter((p) => !p.table_id);
  const seatedParticipants = participants.filter((p) => Boolean(p.table_id));

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[
        { label: eventRow.title },
        { label: 'ניהול האירוע' },
        { label: {
          tables: 'שולחנות וקודי גישה',
          participants: 'משתתפים והרשאות',
          stage4: 'שלב 4 · איחוד יעדים בין שולחנות',
          settings: 'הגדרות האירוע',
        }[activeTab] },
      ]} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => navigate('/')}>
            <ArrowRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>חזרה</span>
          </Button>
          <div>
            <div className="text-xs text-ink-secondary">{orgName} • {eventRow.event_date}</div>
            <h1 className="text-lg font-semibold text-ink-primary">{eventRow.title}</h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageEvent ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/events/${eventRow.id}/print-qr`)}
            >
              <Printer className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>הדפסת דפי QR</span>
            </Button>
          ) : null}
          <Button variant="primary" size="sm" onClick={handleExportExcel}>
            <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>ייצוא לאקסל</span>
          </Button>
        </div>
      </div>

      {toastMsg ? (
        <div className="rounded-xl border border-success-border bg-success-soft px-4 py-2.5 text-sm font-medium text-success-ink">
          {toastMsg}
        </div>
      ) : null}

      {loadError ? (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning-ink">
          {loadError}
          <Button variant="outline" onClick={() => void loadAll()}>נסה שוב</Button>
        </div>
      ) : null}
      {errorMsg ? (
        <div role="alert" className="rounded-xl border border-danger-border bg-danger-soft px-4 py-2.5 text-sm text-danger-ink">
          {errorMsg}
        </div>
      ) : null}

      <Tabs.Root
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as typeof activeTab)}
        dir="rtl"
      >
        <Tabs.List className="flex flex-wrap gap-1.5 rounded-xl border border-border-subtle bg-surface p-1.5">
          {canManageEvent ? (
            <>
              <Tabs.Trigger
                value="tables"
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition data-[state=active]:bg-action-primary data-[state=active]:text-on-canopy"
              >
                <QrCode className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>שולחנות וקודי גישה ({tables.length})</span>
              </Tabs.Trigger>
              <Tabs.Trigger
                value="participants"
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition data-[state=active]:bg-action-primary data-[state=active]:text-on-canopy"
              >
                <Users className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>משתתפים והרשאות ({participants.length})</span>
              </Tabs.Trigger>
            </>
          ) : null}

          <Tabs.Trigger
            value="stage4"
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition data-[state=active]:bg-action-primary data-[state=active]:text-on-canopy"
          >
            <Layers className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>שלב 4 – איחוד בין הקבוצות ({computedInterGoals.length})</span>
          </Tabs.Trigger>

          {canManageEvent ? (
            <Tabs.Trigger
              value="settings"
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition data-[state=active]:bg-action-primary data-[state=active]:text-on-canopy"
            >
              <Settings className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>הגדרות אירוע</span>
            </Tabs.Trigger>
          ) : null}
        </Tabs.List>

        {/* לשונית 1: שולחנות וקודי גישה */}
        <Tabs.Content value="tables" className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* לובי האירוע */}
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <div className="text-sm font-semibold text-ink-primary">
                    הצטרפות לאירוע ללא שיוך לשולחן
                  </div>
                  <div className="text-xs text-ink-secondary">
                    קוד:{' '}
                    <span dir="ltr" className="font-mono font-semibold text-ink-primary">
                      {eventRow.participant_lobby_code}
                    </span>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setShareModal({
                      title: 'הצטרפות לאירוע והמתנה לשיבוץ',
                      subtitle: eventRow.title,
                      code: eventRow.participant_lobby_code,
                      joinUrl: buildJoinUrl({ token: eventRow.participant_lobby_token }),
                      roleLabel: 'משתתף באירוע',
                    })
                  }
                >
                  <QrCode className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>קוד ו-QR</span>
                </Button>
              </CardContent>
            </Card>

            {/* הוספת שולחן חדש */}
            <Card>
              <CardContent className="p-4">
                <form onSubmit={handleAddTable} className="flex items-center gap-2">
                  <div className="flex-1">
                    <Input
                      value={newTableName}
                      onChange={(e) => setNewTableName(e.target.value)}
                      placeholder={`שם לשולחן חדש (ברירת מחדל: שולחן ${tables.length + 1})`}
                    />
                  </div>
                  <Button type="submit" loading={busy}>
                    <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>פתח שולחן</span>
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {tables.map((table) => {
              const tableMembers = participants.filter((p) => p.table_id === table.id);
              const facilitators = tableMembers.filter((p) => p.table_role === 'facilitator');
              const tableGoalsCount = groupGoals.filter((g) => g.table_id === table.id).length;
              const votersCount = new Set(
                votes.filter((v) => v.table_id === table.id).map((v) => v.voter_participant_id),
              ).size;

              return (
                <Card key={table.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      {editingTableId === table.id ? (
                        <div className="flex flex-1 items-center gap-2">
                          <Input
                            value={editingTableName}
                            onChange={(e) => setEditingTableName(e.target.value)}
                          />
                          <Button
                            size="sm"
                            onClick={() => {
                              void handleSaveTableRename(table.id);
                            }}
                          >
                            שמור
                          </Button>
                        </div>
                      ) : (
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-semibold text-ink-primary">{table.name}</h3>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTableId(table.id);
                                setEditingTableName(table.name);
                              }}
                              className="text-ink-secondary hover:text-action-primary"
                              aria-label="עריכת שם שולחן"
                            >
                              <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            </button>
                          </div>
                          <div className="text-xs text-ink-secondary">
                            {tableMembers.length} משתתפים • {tableGoalsCount} יעדים אחודים •{' '}
                            {votersCount} הצביעו
                          </div>
                        </div>
                      )}

                      <StatusBadge tone="primary">שלב {table.current_stage}</StatusBadge>
                    </div>

                    <div className="text-xs text-ink-secondary">
                      מנחי שולחן:{' '}
                      <span className="font-medium text-ink-primary">
                        {facilitators.length > 0
                          ? facilitators.map(getParticipantDisplayName).join(', ')
                          : 'טרם שויך מנחה'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                      <Button
                        size="sm"
                        onClick={() => navigate(`/tables/${table.id}`)}
                      >
                        פתח שולחן
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setShareModal({
                            title: `${table.name} – הצטרפות משתתפים`,
                            subtitle: eventRow.title,
                            code: table.participant_join_code,
                            joinUrl: buildJoinUrl({ token: table.participant_join_token }),
                            roleLabel: 'משתתף בשולחן',
                          })
                        }
                      >
                        <QrCode className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>QR משתתפים</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setShareModal({
                            title: `${table.name} – כניסת מנחה שולחן`,
                            subtitle: eventRow.title,
                            code: table.facilitator_join_code,
                            joinUrl: buildJoinUrl({ token: table.facilitator_join_token }),
                            roleLabel: 'מנחה שולחן',
                          })
                        }
                      >
                        <UserCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        <span>QR מנחה</span>
                      </Button>

                      {tableMembers.length === 0 ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="מחיקת שולחן ריק"
                          onClick={() => {
                            void handleDeleteTable(table);
                          }}
                        >
                          <Trash2 className="h-4 w-4 text-danger-ink" strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </Tabs.Content>

        {/* לשונית 2: משתתפים, לובי, מנחי שולחנות ומנהלי אירוע */}
        <Tabs.Content value="participants" className="mt-4 space-y-5">
          {/* ממתינים בלובי לשיבוץ */}
          <Card>
            <CardHeader>
              <CardTitle>ממתינים לשיבוץ לשולחן ({lobbyParticipants.length})</CardTitle>
              <CardDescription>
                משתתפים שהתחברו דרך קוד/קישור האירוע וטרם שובצו לשולחן ספציפי.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {lobbyParticipants.length === 0 ? (
                <p className="text-sm text-ink-secondary">אין כרגע משתתפים הממתינים לשיבוץ.</p>
              ) : (
                lobbyParticipants.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle px-3.5 py-2.5"
                  >
                    <div className="text-sm font-medium text-ink-primary">
                      {getParticipantDisplayName(p)}
                    </div>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          void handleAssignParticipantTable(p.id, e.target.value);
                        }
                      }}
                      className="min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-2.5 text-[16px] text-ink-primary sm:w-auto"
                    >
                      <option value="">שבץ לשולחן...</option>
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* הוספת משתתף ללא טלפון */}
          <Card>
            <CardHeader>
              <CardTitle>הוספת משתתף ללא טלפון לשולחן</CardTitle>
              <CardDescription>
                מאפשר למנחה השולחן להזין יעדים והצבעה בשקיפות עבור משתתף ללא גישה דיגיטלית.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddManualParticipant} className="flex flex-col gap-2 sm:flex-row">
                <select
                  value={manualTableId}
                  aria-label="שולחן לשיבוץ משתתף"
                  onChange={(e) => setManualTableId(e.target.value)}
                  className="min-h-11 w-full sm:w-auto sm:max-w-[45%] rounded-lg border border-border-subtle bg-surface px-3 text-sm text-ink-primary"
                >
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <div className="flex-1">
                  <Input
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="שם מלא של המשתתף"
                  />
                </div>
                <Button type="submit" loading={busy} disabled={!manualName.trim() || !manualTableId}>
                  <UserPlus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>הוסף לשולחן</span>
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* כלל חברי השולחנות ושיוך תפקידים */}
          <Card>
            <CardHeader>
              <CardTitle>משתתפים ומנחי שולחנות ({seatedParticipants.length})</CardTitle>
              <CardDescription>
                ניתן להעביר משתתף בין שולחנות או למנות מנחה שולחן בלחיצה.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {seatedParticipants.length === 0 ? (
                <p className="text-sm text-ink-secondary">עדיין לא הצטרפו משתתפים לשולחנות.</p>
              ) : (
                seatedParticipants.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle px-3.5 py-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-ink-primary">
                        {getParticipantDisplayName(p)}
                      </span>
                      <StatusBadge tone={p.table_role === 'facilitator' ? 'primary' : 'neutral'}>
                        {p.table_role === 'facilitator' ? 'מנחה שולחן' : 'משתתף'}
                      </StatusBadge>
                      {p.user_id === null ? <StatusBadge tone="warning">ללא טלפון</StatusBadge> : null}
                      {p.user_id === null && editingManualParticipant?.id !== p.id ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`עריכת השם של ${getParticipantDisplayName(p)}`}
                          onClick={() => setEditingManualParticipant({ id: p.id, name: p.manual_display_name ?? '' })}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>

                    {editingManualParticipant?.id === p.id ? (
                      <form onSubmit={handleSaveManualParticipantName} className="flex flex-wrap items-end gap-2">
                        <Input
                          label="שם המשתתף ללא טלפון"
                          value={editingManualParticipant.name}
                          onChange={(e) => setEditingManualParticipant({ id: p.id, name: e.target.value })}
                        />
                        <Button type="submit" size="sm" disabled={!editingManualParticipant.name.trim()}>
                          שמור
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setEditingManualParticipant(null)}>
                          ביטול
                        </Button>
                      </form>
                    ) : null}

                    <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 sm:w-auto">
                      <select
                        value={p.table_id ?? ''}
                        onChange={(e) => {
                          void handleAssignParticipantTable(p.id, e.target.value);
                        }}
                        className="min-h-11 w-full rounded-lg border border-border-subtle bg-surface px-2.5 text-[16px] text-ink-primary sm:w-auto"
                      >
                        {tables.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>

                      {p.user_id !== null ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            void handleToggleParticipantRole(p);
                          }}
                        >
                          {p.table_role === 'facilitator' ? 'שנה למשתתף' : 'מנה למנחה שולחן'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* מנהלי האירוע (רמה 2) */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>מנהלי האירוע ({managers.length})</CardTitle>
                  <CardDescription>
                    מנהל אירוע יכול לפתוח שולחנות, לשבץ משתתפים ולאחד יעדים בשלב 4.
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setShareModal({
                      title: 'הזמנת מנהל אירוע',
                      subtitle: eventRow.title,
                      code: eventRow.manager_join_code,
                      joinUrl: buildJoinUrl({ token: eventRow.manager_join_token }),
                      roleLabel: 'מנהל אירוע',
                    })
                  }
                >
                  <QrCode className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>קוד ו-QR למנהל אירוע</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {isSuperAdmin ? (
                <form onSubmit={handleInviteEventManager} className="flex flex-col gap-2 sm:flex-row">
                  <div className="flex-1">
                    <Input
                      type="email"
                      dir="ltr"
                      value={inviteManagerEmail}
                      onChange={(e) => setInviteManagerEmail(e.target.value)}
                      placeholder="הוסף מנהל אירוע לפי כתובת אימייל..."
                    />
                  </div>
                  <Button type="submit" loading={busy} disabled={!inviteManagerEmail.trim()}>
                    <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>הוסף מנהל אירוע</span>
                  </Button>
                </form>
              ) : null}

              <div className="space-y-2">
                {managers.length === 0 ? (
                  <p className="text-sm text-ink-secondary">טרם הוגדרו מנהלי אירוע נוספים.</p>
                ) : (
                  managers.map((m) => {
                    const prof = m.user_id ? profilesById[m.user_id] : undefined;
                    return (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle px-3.5 py-2.5"
                      >
                        <div>
                          <div className="text-sm font-medium text-ink-primary">
                            {prof?.display_name_he ?? m.invited_email ?? 'מנהל אירוע'}
                          </div>
                          <div className="text-xs text-ink-secondary" dir="ltr">
                            {prof?.email ?? m.invited_email}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge tone={m.user_id ? 'success' : 'neutral'}>
                            {m.user_id ? 'פעיל' : 'ממתין לכניסה ראשונה'}
                          </StatusBadge>
                          {isSuperAdmin ? (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label="הסר מנהל אירוע"
                              onClick={() => {
                                void handleRemoveEventManager(m.id);
                              }}
                            >
                              <Trash2 className="h-4 w-4 text-danger-ink" strokeWidth={1.75} aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </CardContent>
          </Card>
        </Tabs.Content>

        {/* לשונית 3: שלב 4 – איחוד יעדים בין הקבוצות (התוצר הסופי) */}
        <Tabs.Content value="stage4" className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* עמודה ימנית: הצעה לאיחוד בין-קבוצתי + מאגר עולים מהקבוצות */}
            <div className="space-y-4 lg:col-span-6">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>הצעה לאיחוד בין-קבוצתי ({stage4ProposalGoals.length})</CardTitle>
                    <InfoPopover label="איך מאחדים" title="שלב 4 – איחוד בין הקבוצות">
                      <p>
                        צרף מהמאגר למטה יעדים דומים שעלו משולחנות שונים, בחר את אחד הניסוחים
                        ככותרת או נסח כותרת משותפת, ושמור לתיבת יעד אחוד סופית.
                      </p>
                    </InfoPopover>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {stage4ProposalGoals.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-border-subtle p-4 text-center text-sm text-ink-secondary">
                      בחר יעדים מהמאגר למטה כדי לפתוח איחוד בין-קבוצתי.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {stage4ProposalGoals.map((g) => {
                        const tbl = tableMap.get(g.table_id);
                        return (
                          <div
                            key={g.id}
                            className="rounded-xl border border-action-border bg-action-soft/40 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between text-xs text-action-primary font-medium">
                              <span>{tbl?.name ?? 'שולחן'}</span>
                            </div>
                            <p className="text-[15px] font-medium text-ink-primary">{g.title}</p>
                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setStage4TitleInput(g.title)}
                              >
                                <CopyCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                <span>קבע ככותרת</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  void handleSetGroupGoalStage4State(g.id, 'unassigned', null);
                                }}
                              >
                                <Undo2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                <span>החזר למאגר</span>
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <form onSubmit={handleSaveStage4UnifiedGoal} className="space-y-2.5 border-t border-border-subtle pt-3">
                    <label className="block text-sm font-medium text-ink-primary">
                      כותרת היעד האחוד הסופי
                    </label>
                    <Textarea
                      rows={2}
                      value={stage4TitleInput}
                      onChange={(e) => setStage4TitleInput(e.target.value)}
                      placeholder="הקלד כותרת מוסכמת או בחר מהיעדים למעלה..."
                    />
                    <Button
                      type="submit"
                      className="w-full"
                      loading={busy}
                      disabled={stage4ProposalGoals.length === 0}
                    >
                      <Save className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                      <span>שמור יעד אחוד בתוצר הסופי</span>
                    </Button>
                  </form>
                </CardContent>
              </Card>

              {/* מאגר היעדים שעלו מהשולחנות */}
              <Card>
                <CardHeader>
                  <CardTitle>מאגר היעדים שעלו מהשולחנות ({stage4UnassignedGoals.length})</CardTitle>
                  <div className="flex flex-col gap-2 pt-2 sm:flex-row">
                    <div className="relative flex-1">
                      <Input
                        value={stage4Search}
                        onChange={(e) => setStage4Search(e.target.value)}
                        placeholder="חיפוש יעד לפי מילה..."
                        aria-label="חיפוש במאגר היעדים"
                      />
                    </div>
                    <select
                      value={stage4TableFilter}
                      onChange={(e) => setStage4TableFilter(e.target.value)}
                      className="h-10 rounded-lg border border-border-subtle bg-surface px-3 text-sm text-ink-primary"
                    >
                      <option value="all">כל השולחנות</option>
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 max-h-[420px] overflow-y-auto">
                  {stage4UnassignedGoals.length === 0 ? (
                    <p className="text-sm text-ink-secondary">
                      אין יעדים ממתינים במאגר (או סיימתם לאחד את כולם).
                    </p>
                  ) : (
                    stage4UnassignedGoals.map((g) => {
                      const info = stage4GoalInputs.find((x) => x.id === g.id);
                      return (
                        <div
                          key={g.id}
                          className="rounded-xl border border-border-subtle p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between text-xs text-ink-secondary">
                            <span className="font-medium text-action-primary">{info?.tableName}</span>
                            <span>
                              {info?.pointsEarned ?? 0} נק׳ • {info?.votersCount ?? 0} מצביעים
                            </span>
                          </div>
                          <p className="text-[15px] font-medium text-ink-primary">{g.title}</p>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              size="sm"
                              onClick={() => {
                                void handleSetGroupGoalStage4State(g.id, 'proposal', null);
                              }}
                            >
                              <GitMerge className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                              <span>צרף להצעת איחוד</span>
                            </Button>
                            {computedInterGoals.length > 0 ? (
                              <select
                                defaultValue=""
                                onChange={(e) => {
                                  if (e.target.value) {
                                    void handleSetGroupGoalStage4State(
                                      g.id,
                                      'unified',
                                      e.target.value,
                                    );
                                  }
                                }}
                                className="h-9 rounded-lg border border-border-subtle bg-surface px-2 text-xs text-ink-primary"
                              >
                                <option value="">העבר ליעד אחוד קיים...</option>
                                {computedInterGoals.map((ig) => (
                                  <option key={ig.id} value={ig.id}>
                                    {ig.title.slice(0, 42)}
                                  </option>
                                ))}
                              </select>
                            ) : null}
                          </div>
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>
            </div>

            {/* עמודה שמאלית: התוצר הסופי – היעדים האחודים של האירוע */}
            <div className="space-y-3 lg:col-span-6">
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle>
                        התוצר הסופי – יעדים אחודים ({computedInterGoals.length})
                      </CardTitle>
                      <CardDescription>
                        מוצגים לפי מספר השולחנות התומכים ואחוז התמיכה המנורמל (לנטרול פערי גודל).
                      </CardDescription>
                    </div>
                    <InfoPopover label="מה זה תמיכה מנורמלת?" title="נרמול בין שולחנות">
                      <p>
                        כדי ששולחן של 10 אנשים לא יטה את התוצאה מול שולחן של 6 אנשים, אחוז התמיכה
                        מחלק את סך הנקודות שהיעד קיבל בסך הנקודות האפשרי באותם שולחנות.
                      </p>
                    </InfoPopover>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {computedInterGoals.length === 0 ? (
                    <EmptyState
                      icon={<Search className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
                      title="טרם נשמרו יעדים אחודים סופיים"
                      description="בחר יעדים מהמאגר ושמור את היעד האחוד הראשון מימין."
                    />
                  ) : (
                    computedInterGoals.map((ig, index) => (
                      <CompactGoalRow
                        key={ig.id}
                        title={`${index + 1}. ${ig.title}`}
                        primaryMetric={`${ig.supportingTablesCount} מתוך ${ig.totalEventTablesCount} שולחנות • ${ig.normalizedSupportPct}% תמיכה`}
                      >
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs text-ink-secondary">
                              סך נקודות גולמי: {ig.rawPointsSum} • מצביעים: {ig.rawVotersSum} •
                              מציעים: {ig.allAuthors.join(', ') || 'ללא'}
                            </div>
                            <div className="flex items-center gap-1">
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label="הזז למעלה"
                                disabled={index === 0}
                                onClick={() => {
                                  void handleMoveInterOrder(computedInterGoals, index, -1);
                                }}
                              >
                                <ArrowUp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label="הזז למטה"
                                disabled={index === computedInterGoals.length - 1}
                                onClick={() => {
                                  void handleMoveInterOrder(computedInterGoals, index, 1);
                                }}
                              >
                                <ArrowDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                              </Button>
                            </div>
                          </div>

                          {editingInterId === ig.id ? (
                            <div className="flex gap-2">
                              <Input
                                value={editingInterTitle}
                                onChange={(e) => setEditingInterTitle(e.target.value)}
                              />
                              <Button
                                size="sm"
                                onClick={() => {
                                  void handleSaveInterTitle(ig.id);
                                }}
                              >
                                שמור
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setEditingInterId(null)}
                              >
                                ביטול
                              </Button>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingInterId(ig.id);
                                setEditingInterTitle(ig.title);
                              }}
                            >
                              <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                              <span>ערוך כותרת</span>
                            </Button>
                          )}

                          <div className="space-y-2">
                            <div className="text-xs font-medium text-ink-primary">
                              יעדי השולחנות שמרכיבים יעד זה:
                            </div>
                            {ig.constituents.map((c) => (
                              <div
                                key={c.id}
                                className="rounded-lg border border-border-subtle bg-surface p-2.5 space-y-2"
                              >
                                <div className="flex items-center justify-between text-xs text-ink-secondary">
                                  <span className="font-medium text-action-primary">{c.tableName}</span>
                                  <span>
                                    {c.pointsEarned} נק׳ • {c.votersCount} מצביעים
                                  </span>
                                </div>
                                <div className="text-sm text-ink-primary">{c.title}</div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                      void handleSetGroupGoalStage4State(c.id, 'unassigned', null);
                                    }}
                                  >
                                    <Undo2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                    <span>הורד למאגר השולחנות</span>
                                  </Button>
                                  {computedInterGoals.length > 1 ? (
                                    <select
                                      defaultValue=""
                                      onChange={(e) => {
                                        if (e.target.value) {
                                          void handleSetGroupGoalStage4State(
                                            c.id,
                                            'unified',
                                            e.target.value,
                                          );
                                        }
                                      }}
                                      className="h-8 rounded-lg border border-border-subtle bg-surface px-2 text-xs text-ink-primary"
                                    >
                                      <option value="">העבר ליעד אחוד אחר...</option>
                                      {computedInterGoals
                                        .filter((other) => other.id !== ig.id)
                                        .map((other) => (
                                          <option key={other.id} value={other.id}>
                                            {other.title.slice(0, 38)}
                                          </option>
                                        ))}
                                    </select>
                                  ) : null}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </CompactGoalRow>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </Tabs.Content>

        {/* לשונית 4: הגדרות האירוע */}
        <Tabs.Content value="settings" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>הגדרות האירוע ושליטה בסטטוס</CardTitle>
              <CardDescription>
                בסיום האירוע בחר ״האירוע הסתיים · פרסום תוצאות״ ושמור. ההצטרפות תיסגר והמשתתפים יוכלו לראות את התוצאות הסופיות.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <fieldset disabled={savingSettings} className="min-w-0 space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Input
                      label="שם האירוע"
                      value={settingsDraft.title ?? eventRow.title}
                      onChange={(e) => changeSetting('title', e.target.value)}
                      required
                    />
                    <Input
                      label="תאריך האירוע"
                      type="date"
                      dir="ltr"
                      disabled={eventDateLocked}
                      value={settingsDraft.event_date ?? eventRow.event_date}
                      onChange={(e) => changeSetting('event_date', e.target.value)}
                      required
                    />
                    {eventDateLocked ? (
                      <p className="text-[13px] text-ink-secondary">אפשר לשנות תאריך רק באירוע שעוד לא התקיים ושהתוצאות שלו טרם פורסמו.</p>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <label className="flex flex-col gap-1.5 text-sm font-medium text-ink-primary">
                      סטטוס האירוע
                      <select
                        value={settingsDraft.status ?? eventRow.status}
                        onChange={(e) => changeSetting('status', e.target.value as EventStatus)}
                        className="min-h-11 w-full rounded-lg border border-border-control bg-surface px-3 text-[16px]"
                      >
                        <option value="draft">טיוטה</option>
                        <option value="active">פעיל</option>
                        <option value="locked">האירוע הסתיים · פרסום תוצאות</option>
                      </select>
                    </label>
                    <Input
                      label="יעדים לדירוג למשתתף"
                      type="number"
                      min={1}
                      max={15}
                      dir="ltr"
                      value={settingsDraft.votes_per_participant ?? String(eventRow.votes_per_participant)}
                      onChange={(e) => changeSetting('votes_per_participant', e.target.value)}
                      required
                    />
                    <Input
                      label="יעדים שעולים לשלב 4"
                      type="number"
                      min={1}
                      max={30}
                      dir="ltr"
                      value={settingsDraft.advancing_goals_per_group ?? String(eventRow.advancing_goals_per_group)}
                      onChange={(e) => changeSetting('advancing_goals_per_group', e.target.value)}
                      required
                    />
                  </div>

                  <Textarea
                    label="הנחיית כתיבה למשתתפים"
                    rows={3}
                    value={settingsDraft.stage1_prompt ?? eventRow.stage1_prompt}
                    onChange={(e) => changeSetting('stage1_prompt', e.target.value)}
                    required
                  />

                  <div className="rounded-xl border border-border-subtle px-3.5">
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-sm text-ink-primary">
                      <input
                        type="checkbox"
                        checked={settingsDraft.allow_quick_join ?? eventRow.allow_quick_join}
                        onChange={(e) => changeSetting('allow_quick_join', e.target.checked)}
                        className="size-5 shrink-0 accent-action-primary"
                      />
                      <span>כניסה מהירה למשתתפים עם שם מלא</span>
                    </label>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 border-t border-border-subtle py-2 text-sm text-ink-primary">
                      <input
                        type="checkbox"
                        checked={settingsDraft.allow_participant_table_switch ?? eventRow.allow_participant_table_switch}
                        onChange={(e) => changeSetting('allow_participant_table_switch', e.target.checked)}
                        className="size-5 shrink-0 accent-action-primary"
                      />
                      <span>משתתפים בהמתנה יכולים לבחור שולחן</span>
                    </label>
                  </div>
                </fieldset>

                {settingsError ? <p role="alert" className="text-sm text-danger-ink">{settingsError}</p> : null}
                <div role="status" className="text-sm text-ink-secondary">
                  {settingsBaseline && settingKeys.some((key) => key in settingsDraft && settingsBaseline[key] !== eventRow[key])
                    ? 'הגדרה שערכת השתנתה בשרת. כדי לבדוק את הערכים המעודכנים, אפשר לבטל את העריכה ולהתחיל שוב.'
                    : settingsBaseline ? 'יש שינויים שטרם נשמרו.' : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" loading={savingSettings} disabled={!settingsBaseline}>
                    <Check className="size-4" aria-hidden="true" />
                    {settingsDraft.status === 'locked' && eventRow.status !== 'locked' ? 'סיום האירוע ופרסום תוצאות' : 'שמירת הגדרות'}
                  </Button>
                  {settingsBaseline ? (
                    <Button variant="outline" disabled={savingSettings} onClick={() => {
                      setSettingsDraft({});
                      setSettingsBaseline(null);
                      setSettingsError(null);
                    }}>ביטול שינויים</Button>
                  ) : null}
                </div>
              </form>
            </CardContent>
          </Card>
        </Tabs.Content>
      </Tabs.Root>

      <AccessShareModal
        open={Boolean(shareModal)}
        onClose={() => setShareModal(null)}
        title={shareModal?.title ?? ''}
        subtitle={shareModal?.subtitle ?? ''}
        code={shareModal?.code ?? ''}
        joinUrl={shareModal?.joinUrl ?? ''}
        roleLabel={shareModal?.roleLabel ?? ''}
      />
    </div>
  );
}
