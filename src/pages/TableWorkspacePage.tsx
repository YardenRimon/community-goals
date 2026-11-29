import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  ArrowLeft,
  ChevronDown,
  SlidersHorizontal,
  BarChart3,
  CopyCheck,
  GitMerge,
  Lock,
  Pencil,
  Plus,
  QrCode,
  Save,
  Share2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { AccessShareModal } from '@/components/shared/AccessShareModal';
import { getSharingGuide } from '@/components/table/sharingGuide';
import { MobileVotingPanel } from '@/components/table/MobileVotingPanel';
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
  StrengthBadge,
  Textarea,
  Tooltip,
} from '@/components/ui';
import { useAuth, type ProfileRow } from '@/lib/authContext';
import { buildJoinUrl } from '@/lib/codes';
import { rankGroupGoals, type ConstituentAuthorRecord } from '@/lib/scoring';
import { supabase } from '@/lib/supabase';
import { useScopedDraft } from '@/lib/useScopedDraft';
import type { Database, TableStage } from '@/types/database';

type EventRow = Database['public']['Tables']['events']['Row'];
type TableRow = Database['public']['Tables']['event_tables']['Row'];
type ParticipantRow = Database['public']['Tables']['event_participants']['Row'];
type PersonalGoalRow = Database['public']['Tables']['personal_goals']['Row'];
type GroupGoalRow = Database['public']['Tables']['group_unified_goals']['Row'];
type VoteRow = Pick<Database['public']['Tables']['group_votes']['Row'],
  'table_id' | 'voter_participant_id' | 'group_unified_goal_id' | 'rank_position' | 'points'>;

function parseGoalDraft(raw: string): string | null {
  const value: unknown = JSON.parse(raw);
  return typeof value === 'string' ? value : null;
}

function parseBallotDraft(raw: string): string[] | null {
  const value: unknown = JSON.parse(raw);
  return Array.isArray(value) && value.every((id) => typeof id === 'string')
    ? [...new Set<string>(value)]
    : null;
}

export function TableWorkspacePage() {
  const { tableId } = useParams();
  const { user } = useAuth();
  return <TableWorkspace key={JSON.stringify([tableId, user?.id])} />;
}

function TableWorkspace() {
  const { tableId } = useParams<{ tableId: string }>();
  const navigate = useNavigate();
  const { user, profile, loading: authLoading } = useAuth();

  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const [tableRow, setTableRow] = React.useState<TableRow | null>(null);
  const [eventRow, setEventRow] = React.useState<EventRow | null>(null);
  const [participants, setParticipants] = React.useState<ParticipantRow[]>([]);
  const [profilesById, setProfilesById] = React.useState<Record<string, ProfileRow>>({});
  const [personalGoals, setPersonalGoals] = React.useState<PersonalGoalRow[]>([]);
  const [groupGoals, setGroupGoals] = React.useState<GroupGoalRow[]>([]);
  const [votes, setVotes] = React.useState<VoteRow[]>([]);
  const [privateCounts, setPrivateCounts] = React.useState<Record<string, number>>({});
  const [isEventManager, setIsEventManager] = React.useState(false);

  // Acting participant (for facilitator entering goals/votes on behalf of phone-less member)
  const [actingParticipantId, setActingParticipantId] = React.useState<string>('');
  const [tableView, setTableView] = React.useState<'manage' | 'participate' | null>(null);
  const [showQrModal, setShowQrModal] = React.useState(false);
  const [toolsOpen, setToolsOpen] = React.useState(false);
  const [manualNameInput, setManualNameInput] = React.useState('');

  const [editingGoalId, setEditingGoalId] = React.useState<string | null>(null);
  const [editingGoalText, setEditingGoalText] = React.useState('');

  // Stage 2 Facilitator Merge Title & Unified Goal edit
  const [mergeTitleInput, setMergeTitleInput] = React.useState('');
  const [editingUnifiedId, setEditingUnifiedId] = React.useState<string | null>(null);
  const [editingUnifiedTitle, setEditingUnifiedTitle] = React.useState('');

  const [goalError, setGoalError] = React.useState<string | null>(null);
  const [ballotError, setBallotError] = React.useState<string | null>(null);
  const [submittingBallot, setSubmittingBallot] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const loadSequence = React.useRef(0);

  function changeView() {
    switchActingParticipant('');
    setTableView(isFacilitator ? 'participate' : 'manage');
    setToolsOpen(false);
  }

  function showToast(msg: string) {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }

  const loadWorkspace = React.useCallback(async () => {
    if (!supabase || !tableId || !user) return;
    const request = ++loadSequence.current;
    try {
      const { data: tbl, error: tblErr } = await supabase
        .rpc('read_event_tables', { p_table_id: tableId })
        .maybeSingle();

      if (request !== loadSequence.current) return;
      if (tblErr) throw tblErr;
      if (!tbl) {
        setTableRow(null);
        setLoadError(null);
        return;
      }

      const [
        { data: ev, error: evError },
        { data: parts, error: partsError },
        { data: pGoals, error: pGoalsError },
        { data: gGoals, error: gGoalsError },
        { data: vts, error: vtsError },
        { data: counts, error: countsError },
        { data: mgrRows, error: mgrRowsError },
      ] = await Promise.all([
        supabase.rpc('read_events', { p_event_id: tbl.event_id }).single(),
        supabase
          .from('event_participants')
          .select('*')
          .eq('table_id', tableId)
          .order('turn_order', { ascending: true }),
        supabase
          .from('personal_goals')
          .select('*')
          .eq('table_id', tableId)
          .order('created_at', { ascending: true }),
        supabase
          .from('group_unified_goals')
          .select('*')
          .eq('table_id', tableId)
          .order('created_at', { ascending: true }),
        supabase.from('group_votes').select('*').eq('table_id', tableId),
        supabase.rpc('get_table_private_goal_counts', { p_table_id: tableId }),
        supabase
          .from('event_managers')
          .select('id')
          .eq('event_id', tbl.event_id)
          .eq('user_id', user.id),
      ]);

      const readError = evError ?? partsError ?? pGoalsError ?? gGoalsError ?? vtsError ?? countsError ?? mgrRowsError;
      if (readError) throw readError;

      const partList = parts ?? [];
      const userIds = Array.from(
        new Set(partList.map((p) => p.user_id).filter((id): id is string => Boolean(id))),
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
      setTableRow(tbl);
      setEventRow(ev);
      setParticipants(partList);
      setPersonalGoals(pGoals ?? []);
      setGroupGoals(gGoals ?? []);
      setVotes(vts ?? []);
      setIsEventManager((mgrRows ?? []).length > 0);
      setProfilesById(profileMap);
      const countMap: Record<string, number> = {};
      for (const count of counts ?? []) {
        countMap[count.author_participant_id] = Number(count.private_count);
      }
      setPrivateCounts(countMap);

      const myPart = partList.find((p) => p.user_id === user.id);
      setActingParticipantId((prev) => {
        if (prev && partList.some((p) => p.id === prev)) return prev;
        return myPart?.id ?? '';
      });
    } catch {
      if (request === loadSequence.current) setLoadError('לא הצלחנו לעדכן את נתוני השולחן. אפשר לנסות שוב.');
    } finally {
      if (request === loadSequence.current) setLoading(false);
    }
  }, [tableId, user]);

  React.useEffect(() => {
    if (!authLoading && user) {
      void loadWorkspace();
    }
    return () => { loadSequence.current++; };
  }, [authLoading, loadWorkspace, user]);

  // Realtime sync + visibility reconnect sync
  React.useEffect(() => {
    if (!supabase || !tableId || !user) return;
    const channel = supabase
      .channel(`table-ws-${tableId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'event_tables', filter: `id=eq.${tableId}` },
        () => void loadWorkspace(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'event_participants', filter: `table_id=eq.${tableId}` },
        () => void loadWorkspace(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'personal_goals', filter: `table_id=eq.${tableId}` },
        () => void loadWorkspace(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'group_unified_goals', filter: `table_id=eq.${tableId}` },
        () => void loadWorkspace(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'group_votes', filter: `table_id=eq.${tableId}` },
        () => void loadWorkspace(),
      )
      .subscribe();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadWorkspace();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      void supabase?.removeChannel(channel);
    };
  }, [loadWorkspace, tableId, user]);

  const myParticipant = participants.find((p) => p.user_id === user?.id) ?? null;
  const isSuperAdmin = profile?.system_role === 'super_admin';
  const canManageTable = isSuperAdmin || isEventManager || myParticipant?.table_role === 'facilitator';
  const canChooseTableView = canManageTable && Boolean(myParticipant);
  const defaultTableView = myParticipant?.table_role === 'participant' ? 'participate' : 'manage';
  const isFacilitator = canManageTable && (!canChooseTableView || (tableView ?? defaultTableView) === 'manage');

  const manualParticipants = participants.filter((p) => p.user_id === null);
  const actingParticipant =
    (isFacilitator ? manualParticipants.find((p) => p.id === actingParticipantId) : undefined)
    ?? myParticipant;

  const draftScope = user && tableId && actingParticipant
    ? JSON.stringify([user.id, tableId, actingParticipant.id])
    : null;
  const [goalDraft, setNewGoalText] = useScopedDraft(draftScope && `goal-draft:v2:${draftScope}`, parseGoalDraft);
  const [ballotDraft, setSelectedVoteIds] = useScopedDraft(draftScope && `ballot-draft:v2:${draftScope}`, parseBallotDraft);
  const newGoalText = goalDraft ?? '';
  const savedVoteIds = votes
    .filter((vote) => vote.voter_participant_id === actingParticipant?.id)
    .sort((a, b) => a.rank_position - b.rank_position)
    .map((vote) => vote.group_unified_goal_id);
  const availableGoalIds = new Set(groupGoals.map((goal) => goal.id));
  const selectedVoteIds = (ballotDraft ?? savedVoteIds)
    .filter((id) => availableGoalIds.has(id))
    .slice(0, eventRow?.votes_per_participant ?? groupGoals.length);

  function switchActingParticipant(id: string) {
    setEditingGoalId(null);
    setEditingGoalText('');
    setBallotError(null);
    setGoalError(null);
    setActingParticipantId(id);
  }

  function getParticipantName(part: ParticipantRow): string {
    if (part.manual_display_name) return part.manual_display_name;
    if (part.user_id && profilesById[part.user_id]) {
      return profilesById[part.user_id].display_name_he;
    }
    return 'משתתף';
  }

  // Stage switching (Facilitator / Manager)
  async function handleSetTableStage(stage: TableStage) {
    if (!supabase || !tableRow) return;
    const updates: Database['public']['Tables']['event_tables']['Update'] = {
      current_stage: stage,
    };
    if (stage === 2 && !tableRow.active_turn_participant_id && participants.length > 0) {
      updates.active_turn_participant_id = participants[0].id;
    }
    setErrorMsg(null);
    const { error } = await supabase.from('event_tables').update(updates).eq('id', tableRow.id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setToolsOpen(false);
    await loadWorkspace();
  }

  // Manual phone-less participant add
  async function handleAddManualMember(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !tableRow || !eventRow || !manualNameInput.trim()) return;
    setBusy(true);
    try {
      const nextTurn =
        participants.length > 0 ? Math.max(...participants.map((p) => p.turn_order)) + 1 : 1;
      const { data, error } = await supabase
        .from('event_participants')
        .insert({
          event_id: eventRow.id,
          table_id: tableRow.id,
          manual_display_name: manualNameInput.trim(),
          table_role: 'participant',
          turn_order: nextTurn,
        })
        .select('*')
        .single();

      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setManualNameInput('');
      if (data) switchActingParticipant(data.id);
      setToolsOpen(false);
      showToast('המשתתף נוסף לשולחן');
      await loadWorkspace();
    } finally {
      setBusy(false);
    }
  }

  // Stage 1: Personal Goal CRUD (Strictly Private)
  async function handleAddPersonalGoal(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !tableRow || !eventRow || !actingParticipant || !newGoalText.trim()) return;
    setBusy(true);
    setGoalError(null);
    try {
      const { error } = await supabase.from('personal_goals').insert({
        event_id: eventRow.id,
        table_id: tableRow.id,
        author_participant_id: actingParticipant.id,
        content: newGoalText.trim(),
        box_state: 'private',
      });
      if (error) {
        setGoalError('לא הצלחנו לשמור את היעד. הטיוטה נשמרה במסך ואפשר לנסות שוב.');
        return;
      }
      setNewGoalText(null);
      showToast('היעד נשמר באופן פרטי');
      await loadWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEditPersonalGoal(goalId: string) {
    if (!supabase || !editingGoalText.trim()) return;
    const { error } = await supabase
      .from('personal_goals')
      .update({ content: editingGoalText.trim() })
      .eq('id', goalId);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setEditingGoalId(null);
    setEditingGoalText('');
    await loadWorkspace();
  }

  async function handleDeletePersonalGoal(goalId: string) {
    if (!supabase) return;
    const { error } = await supabase.from('personal_goals').delete().eq('id', goalId);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    await loadWorkspace();
  }

  // Stage 2: Present to Proposal / Join Similar / Return to Private (NEVER chain .select() when setting private!)
  async function handlePresentToAll(goal: PersonalGoalRow) {
    if (!supabase) return;
    setErrorMsg(null);
    const { data: startedProposal, error } = await supabase.rpc('present_personal_goal', {
      p_goal_id: goal.id,
    });
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    if (startedProposal && !mergeTitleInput.trim()) setMergeTitleInput(goal.content);
    await loadWorkspace();
  }

  async function handleReturnGoalToPrivate(goal: PersonalGoalRow) {
    if (!supabase) return;
    setErrorMsg(null);
    const { error } = await supabase.rpc('return_personal_goal_to_private', { p_goal_id: goal.id });
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    showToast('היעד הוחזר למצב פרטי');
    await loadWorkspace();
  }

  async function handleMoveGoalToUnified(goal: PersonalGoalRow, targetUnifiedId: string) {
    if (!supabase || !targetUnifiedId) return;
    const oldUnifiedId = goal.group_unified_goal_id;

    const { error } = await supabase
      .from('personal_goals')
      .update({
        box_state: 'unified',
        is_proposal_starter: false,
        group_unified_goal_id: targetUnifiedId,
      })
      .eq('id', goal.id);

    if (error) {
      setErrorMsg(error.message);
      return;
    }

    if (oldUnifiedId && oldUnifiedId !== targetUnifiedId) {
      const remaining = personalGoals.filter(
        (pg) => pg.id !== goal.id && pg.group_unified_goal_id === oldUnifiedId,
      );
      if (remaining.length === 0) {
        await supabase.from('group_unified_goals').delete().eq('id', oldUnifiedId);
      }
    }

    showToast('היעד הועבר לתיבת היעד האחוד שנבחרה');
    await loadWorkspace();
  }

  async function handleAdvanceTurn() {
    if (!supabase || !tableRow) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const { error } = await supabase.rpc('advance_table_turn', { p_table_id: tableRow.id });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      await loadWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleGrantManualTurn(participantId: string) {
    if (!supabase || !tableRow) return;
    await supabase
      .from('event_tables')
      .update({
        active_turn_participant_id: participantId,
        has_presented_in_turn: false,
      })
      .eq('id', tableRow.id);
    await loadWorkspace();
  }

  async function handleToggleOpenRoundMode() {
    if (!supabase || !tableRow) return;
    await supabase
      .from('event_tables')
      .update({ open_round_mode: !tableRow.open_round_mode })
      .eq('id', tableRow.id);
    await loadWorkspace();
  }

  async function handleSaveProposalAsUnifiedGoal(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !tableRow) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.rpc('merge_table_proposal', {
        p_table_id: tableRow.id,
        p_title: mergeTitleInput.trim(),
      });
      if (error) {
        setErrorMsg(error.message);
        return;
      }
      setMergeTitleInput('');
      showToast('היעד נשמר והתור עבר הלאה');
      await loadWorkspace();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveUnifiedGoalTitle(unifiedId: string) {
    if (!supabase || !editingUnifiedTitle.trim()) return;
    await supabase
      .from('group_unified_goals')
      .update({ title: editingUnifiedTitle.trim() })
      .eq('id', unifiedId);
    setEditingUnifiedId(null);
    await loadWorkspace();
  }

  // Stage 3: Submit ballot & Facilitator Lock / Top-N Cutoff
  async function handleSubmitBallot(rankedIds: string[]) {
    if (!supabase || !tableRow || !actingParticipant || submittingBallot) return;
    setBallotError(null);
    setSubmittingBallot(true);
    try {
      const { error } = await supabase.rpc('submit_table_ballot', {
        p_table_id: tableRow.id,
        p_voter_participant_id: actingParticipant.id,
        p_ranked_goal_ids: rankedIds,
      });
      if (error) {
        setBallotError('לא הצלחנו לשמור את ההצבעה. הדירוג נשמר במסך ואפשר לנסות שוב.');
        return;
      }
      // Keep the confirmed order visible until the refreshed server ballot arrives.
      // Clear the draft only after the request has been confirmed.
      loadSequence.current++;
      setVotes((previous) => [
        ...previous.filter((vote) => vote.voter_participant_id !== actingParticipant.id),
        ...rankedIds.map((id, index) => ({
          table_id: tableRow.id,
          voter_participant_id: actingParticipant.id,
          group_unified_goal_id: id,
          rank_position: index + 1,
          points: rankedIds.length - index,
        })),
      ]);
      setSelectedVoteIds(null);
      await loadWorkspace();
      showToast(`ההצבעה עבור ${getParticipantName(actingParticipant)} נשמרה`);
    } finally {
      setSubmittingBallot(false);
    }
  }

  async function handleToggleVotingLock() {
    if (!supabase || !tableRow) return;
    setErrorMsg(null);
    const { error } = await supabase.rpc('set_table_voting_lock', {
      p_table_id: tableRow.id,
      p_locked: !tableRow.voting_locked,
    });
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    await loadWorkspace();
  }

  async function handleToggleAdvancesToStage4(goalId: string, nextValue: boolean) {
    if (!supabase) return;
    await supabase
      .from('group_unified_goals')
      .update({ advances_to_stage4: nextValue })
      .eq('id', goalId);
    await loadWorkspace();
  }

  if ((loading && user) || authLoading) {
    return (
      <Card>
        <CardContent className="p-6 text-center text-sm text-ink-secondary">
          טוען את סביבת העבודה של השולחן...
        </CardContent>
      </Card>
    );
  }

  if (!tableRow || !eventRow) {
    return (
      <EmptyState
        action={loadError ? <Button onClick={() => void loadWorkspace()}>נסה שוב</Button> : undefined}
        icon={<Lock className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />}
        title="השולחן אינו זמין"
        description={loadError ?? 'ודא שהצטרפת לשולחן עם קישור או קוד תקין.'}
      />
    );
  }

  const participantMap = new Map(participants.map((p) => [p.id, p]));
  const activeTurnParticipant =
    participants.find((p) => p.id === tableRow.active_turn_participant_id) ?? participants[0] ?? null;

  const proposalGoals = personalGoals.filter((pg) => pg.box_state === 'proposal');
  const myPrivateGoals = actingParticipant
    ? personalGoals.filter(
        (pg) => pg.author_participant_id === actingParticipant.id && pg.box_state === 'private',
      )
    : [];

  const votableGoals = groupGoals.map((gg) => {
    const authors: ConstituentAuthorRecord[] = personalGoals
      .filter((pg) => pg.group_unified_goal_id === gg.id)
      .map((pg) => {
        const part = participantMap.get(pg.author_participant_id);
        return {
          participantId: pg.author_participant_id,
          name: part ? getParticipantName(part) : 'משתתף',
          originalContent: pg.content,
        };
      });
    return {
      id: gg.id,
      title: gg.title,
      authors,
    };
  });

  const maxPts = Math.min(eventRow.votes_per_participant, Math.max(1, groupGoals.length));
  const rankedResults = rankGroupGoals(
    groupGoals.map((gg) => ({
      id: gg.id,
      tableId: gg.table_id,
      title: gg.title,
      advancesToStage4: gg.advances_to_stage4,
      authors: personalGoals
        .filter((pg) => pg.group_unified_goal_id === gg.id)
        .map((pg) => {
          const part = participantMap.get(pg.author_participant_id);
          return {
            participantId: pg.author_participant_id,
            name: part ? getParticipantName(part) : 'משתתף',
            originalContent: pg.content,
          };
        }),
      votes: votes
        .filter((v) => v.group_unified_goal_id === gg.id)
        .map((v) => {
          const part = participantMap.get(v.voter_participant_id);
          return {
            voterParticipantId: v.voter_participant_id,
            voterName: part ? getParticipantName(part) : 'משתתף',
            points: v.points,
          };
        }),
    })),
    { maxPointsPerVote: maxPts, advancingLimit: eventRow.advancing_goals_per_group },
  );

  const uniqueVoterIds = new Set(votes.map((v) => v.voter_participant_id));

  const isActingUsersTurn =
    Boolean(actingParticipant) && activeTurnParticipant?.id === actingParticipant?.id;

  const canOpenProposal =
    proposalGoals.length === 0 &&
    (tableRow.open_round_mode || (isActingUsersTurn && !tableRow.has_presented_in_turn));
  const hasProposal = proposalGoals.length > 0;

  const stage = tableRow.current_stage;
  const stages = ['כתיבה', 'שיתוף', 'הצבעה'];
  const proxy = isFacilitator && actingParticipant?.user_id === null;
  const writers = participants.filter((p) => privateCounts[p.id] > 0).length;
  const readyToVote = !hasProposal && groupGoals.length > 0 && writers === 0;
  const allVoted = participants.length > 0 && uniqueVoterIds.size === participants.length;
  const needsWriting = !hasProposal && !groupGoals.length && writers === 0;
  const sharingGuide = getSharingGuide({
    needsWriting,
    hasProposal,
    readyToVote,
    isFacilitator,
    openRound: tableRow.open_round_mode,
    presenterName: activeTurnParticipant ? getParticipantName(activeTurnParticipant) : null,
    actingTurn: isActingUsersTurn,
    actingForAnother: proxy,
    presenterNeedsHelp: activeTurnParticipant?.user_id === null,
    canShareGoal: canOpenProposal && myPrivateGoals.length > 0,
  });
  const eventPath = `/events/${eventRow.id}/manage`;
  const stageFourPath = `${eventPath}?tab=stage4`;

  return (
    <div className="table-workspace mx-auto max-w-3xl space-y-4">
      <header className="space-y-1">
        {isFacilitator || eventRow.status === 'locked' ? (
          <Link
            className="inline-flex min-h-11 items-center text-sm text-walnut underline-offset-4 hover:underline"
            to={isFacilitator ? eventPath : `/events/${eventRow.id}/lobby`}
          >
            {eventRow.title}
          </Link>
        ) : (
          <p className="text-sm text-ink-secondary">{eventRow.title}</p>
        )}
        <div className="flex items-center justify-between gap-3">
          <h1 className="min-w-0 text-xl font-bold">{tableRow.name}</h1>
          {isFacilitator ? (
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              aria-expanded={toolsOpen}
              aria-controls="table-tools"
              onClick={() => setToolsOpen(!toolsOpen)}
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              כלי שולחן
            </Button>
          ) : canChooseTableView ? (
            <Button
              size="sm"
              variant="outline"
              className="shrink-0"
              disabled={busy || submittingBallot}
              onClick={changeView}
            >
              חזרה להנחיה
            </Button>
          ) : null}
        </div>
      </header>

      {isFacilitator && (
        <section
          id="table-tools"
          hidden={!toolsOpen}
          aria-label="כלי שולחן"
          className="space-y-4 rounded-xl border border-border-subtle bg-surface p-4"
        >
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setShowQrModal(true)}>
              <QrCode className="size-4" aria-hidden="true" />
              קוד הצטרפות
            </Button>
            {canChooseTableView && (
              <Button size="sm" variant="outline" disabled={busy || submittingBallot} onClick={changeView}>
                השתתפות אישית
              </Button>
            )}
            <Link className="table-link" to={stageFourPath}>
              איחוד בין שולחנות
            </Link>
          </div>
          <fieldset className="space-y-2">
            <legend className="font-medium">שינוי השלב לכל השולחן</legend>
            <div className="grid grid-cols-3 gap-1.5">
              {([1, 2, 3] as const).map((step) => (
                <Button
                  key={step}
                  size="sm"
                  variant="outline"
                  disabled={stage === step || busy || submittingBallot}
                  onClick={() => void handleSetTableStage(step)}
                >
                  {stages[step - 1]}
                </Button>
              ))}
            </div>
          </fieldset>
          <form
            onSubmit={handleAddManualMember}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2"
          >
            <Input
              label="הוספת משתתף ללא טלפון"
              autoComplete="off"
              value={manualNameInput}
              onChange={(e) => setManualNameInput(e.target.value)}
              placeholder="שם מלא"
            />
            <Button type="submit" size="sm" variant="outline" loading={busy} disabled={!manualNameInput.trim()}>
              הוספה
            </Button>
          </form>
          {manualParticipants.length > 0 && (
            <label className="block space-y-1 font-medium">
              <span>הזנה בשם משתתף ללא טלפון</span>
              <select
                value={proxy ? actingParticipant.id : ''}
                disabled={busy || submittingBallot}
                onChange={(e) => {
                  switchActingParticipant(e.target.value);
                  setToolsOpen(false);
                }}
                className="table-select"
              >
                <option value="">בחירת משתתף</option>
                {manualParticipants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {getParticipantName(p)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </section>
      )}

      {proxy && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-warning-soft px-3 text-warning-ink">
          <strong>
            הזנה בשם <bdi>{getParticipantName(actingParticipant)}</bdi>
          </strong>
          <Button
            size="sm"
            variant="ghost"
            className="shrink-0"
            disabled={busy || submittingBallot}
            onClick={() => switchActingParticipant(myParticipant?.id ?? '')}
          >
            סיום הזנה
          </Button>
        </div>
      )}

      {toastMsg ? (
        <div role="status" className="rounded-xl border border-success-border bg-success-soft px-4 py-2.5 text-sm font-medium text-success-ink">
          {toastMsg}
        </div>
      ) : null}

      {loadError ? (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning-ink">
          {loadError}
          <Button variant="outline" onClick={() => void loadWorkspace()}>נסה שוב</Button>
        </div>
      ) : null}

      {errorMsg ? (
        <div role="alert" className="rounded-xl border border-danger-border bg-danger-soft px-4 py-2.5 text-sm text-danger-ink">
          {errorMsg}
        </div>
      ) : null}

      <section
        aria-label="השלב הנוכחי"
        className="overflow-hidden rounded-xl border border-action-border bg-surface"
      >
        <ol aria-label="שלבי השולחן" className="grid grid-cols-3 border-b border-border-subtle bg-page/50">
          {stages.map((name, index) => (
            <li
              key={name}
              aria-current={stage === index + 1 ? 'step' : undefined}
              className={`border-t-[3px] px-1 py-2 text-center text-xs ${
                stage === index + 1
                  ? 'border-action-primary bg-action-soft font-bold text-action-primary'
                  : 'border-transparent text-ink-secondary'
              }`}
            >
              {index + 1} · {name}
            </li>
          ))}
        </ol>
        <div className="space-y-2 px-4 py-4 sm:px-5">
          {stage === 1 && (
            <>
              <h2 className="table-heading">{isFacilitator ? 'מתחילים ביעד אישי' : 'מה חשוב לך לקדם?'}</h2>
              <p>
                {isFacilitator
                  ? 'כל משתתף כותב יעד אישי בטלפון. כשמסיימים לכתוב, מתחילים לשתף לפי התור.'
                  : 'כותבים כל יעד בנפרד. הוא נשאר פרטי עד השיתוף בשולחן.'}
              </p>
              {isFacilitator && (
                <>
                  <p className="text-sm text-ink-secondary">
                    {writers} מתוך {participants.length} כתבו יעד
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {writers === 0 && (
                      <Button size="sm" onClick={() => setShowQrModal(true)}>
                        <QrCode className="size-4" aria-hidden="true" />
                        הזמנה לשולחן
                      </Button>
                    )}
                    {writers > 0 && (
                      <Button
                        size="sm"
                        disabled={busy || submittingBallot}
                        onClick={() => void handleSetTableStage(2)}
                      >
                        התחלת סבב השיתוף <ArrowLeft className="size-4" aria-hidden="true" />
                      </Button>
                    )}
                    {canChooseTableView && !proxy && (
                      <Button size="sm" variant="outline" disabled={busy} onClick={changeView}>
                        היעדים שלי
                      </Button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
          {stage === 2 && (
            <>
              <p className="text-xs font-medium text-action-primary">סבב {tableRow.round_number}</p>
              <h2 className="table-heading">{sharingGuide.title}</h2>
              <p>{sharingGuide.instruction}</p>
              <div className="flex flex-wrap items-center gap-2">
                {isFacilitator && needsWriting && (
                  <Button size="sm" disabled={busy} onClick={() => void handleSetTableStage(1)}>
                    חזרה לכתיבה
                  </Button>
                )}
                {isFacilitator &&
                  !needsWriting &&
                  !hasProposal &&
                  !readyToVote &&
                  !tableRow.open_round_mode &&
                  activeTurnParticipant?.user_id === null &&
                  !isActingUsersTurn && (
                    <Button size="sm" onClick={() => switchActingParticipant(activeTurnParticipant.id)}>
                      הזנה בשם המשתתף
                    </Button>
                  )}
                {!needsWriting &&
                  !readyToVote &&
                  !hasProposal &&
                  activeTurnParticipant &&
                  (isFacilitator || isActingUsersTurn) && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleAdvanceTurn()}
                    >
                      העברת התור
                    </Button>
                  )}
                {isFacilitator && readyToVote && (
                  <Button size="sm" disabled={busy} onClick={() => void handleSetTableStage(3)}>
                    מעבר להצבעה <ArrowLeft className="size-4" aria-hidden="true" />
                  </Button>
                )}
              </div>
            </>
          )}
          {stage === 3 && (
            <>
              <h2 className="table-heading">
                {tableRow.voting_locked
                  ? 'ההצבעה הסתיימה'
                  : !groupGoals.length
                    ? 'עדיין אין יעדים להצבעה'
                    : allVoted && isFacilitator
                      ? 'כל ההצבעות התקבלו'
                      : isFacilitator
                        ? 'ההצבעה פתוחה'
                        : 'אילו יעדים הכי חשובים לך?'}
              </h2>
              <p>
                {tableRow.voting_locked
                  ? isFacilitator
                    ? 'אפשר לעיין בתוצאות ולהמשיך לאיחוד היעדים בין השולחנות.'
                    : 'תוצאות השולחן מופיעות למטה.'
                  : isFacilitator && !groupGoals.length
                    ? 'כדי לפתוח הצבעה, חוזרים לשיתוף ושומרים יעד משותף.'
                    : isFacilitator && allVoted
                      ? 'אפשר לנעול את ההצבעה ולעיין בדירוג הסופי.'
                      : isFacilitator
                        ? 'כל משתתף בוחר יעדים ומדרג אותם בטלפון. בסיום נועלים את ההצבעה.'
                        : !groupGoals.length
                          ? 'ההצבעה תתאפשר אחרי שהשולחן ישמור יעד משותף.'
                          : 'בוחרים יעדים, מסדרים לפי עדיפות ושולחים את הדירוג.'}
              </p>
              {isFacilitator && (
                <>
                  <p className="text-sm text-ink-secondary">
                    {uniqueVoterIds.size} מתוך {participants.length} הצביעו
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {!tableRow.voting_locked && !groupGoals.length && (
                      <Button size="sm" disabled={busy} onClick={() => void handleSetTableStage(2)}>
                        חזרה לשיתוף
                      </Button>
                    )}
                    {!tableRow.voting_locked &&
                      groupGoals.length > 0 &&
                      canChooseTableView &&
                      !proxy &&
                      !savedVoteIds.length && (
                        <Button size="sm" disabled={busy || submittingBallot} onClick={changeView}>
                          להצבעה שלי
                        </Button>
                      )}
                    {tableRow.voting_locked && (
                      <Button size="sm" onClick={() => navigate(stageFourPath)}>
                        לאיחוד בין השולחנות <ArrowLeft className="size-4" aria-hidden="true" />
                      </Button>
                    )}
                    {(tableRow.voting_locked || groupGoals.length > 0) && (
                      <Button
                        size="sm"
                        variant={allVoted && !tableRow.voting_locked ? 'primary' : 'outline'}
                        disabled={busy || submittingBallot}
                        onClick={() => void handleToggleVotingLock()}
                      >
                        {tableRow.voting_locked ? 'פתיחה מחדש' : 'נעילת ההצבעה'}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </section>

      {/* ===================================================================== */}
      {/* שלב 1: כתיבת יעדים אישיים */}
      {/* ===================================================================== */}
      {tableRow.current_stage === 1 ? (
        <div className="space-y-4">
          {actingParticipant && (!isFacilitator || proxy) && (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>
                      {proxy ? `יעדים של ${getParticipantName(actingParticipant)}` : 'היעדים שלי'}
                  </CardTitle>
                  <InfoPopover label="הנחיה לניסוח" title="איך לנסח יעד קונקרטי?">
                    <p>{eventRow.stage1_prompt}</p>
                  </InfoPopover>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                  <form onSubmit={handleAddPersonalGoal} className="space-y-3">
                    <Textarea
                      label="יעד חדש"
                      value={newGoalText}
                      readOnly={busy}
                      error={goalError ?? undefined}
                      onChange={(e) => setNewGoalText(e.target.value)}
                      placeholder="הייתי רוצה שנקדם יחד…"
                    />
                    <Button type="submit" className="w-full sm:w-auto" loading={busy} disabled={!newGoalText.trim()}>
                      <Plus className="size-[18px]" aria-hidden="true" />
                      הוספת יעד
                    </Button>
                  </form>

                <div className="space-y-2">
                  {myPrivateGoals.map((goal) => (
                      <div
                        key={goal.id}
                        className="rounded-xl border border-border-subtle bg-surface p-3"
                      >
                        {editingGoalId === goal.id ? (
                          <div className="space-y-2">
                            <Input
                              value={editingGoalText}
                              onChange={(e) => setEditingGoalText(e.target.value)}
                            />
                            <div className="flex justify-end gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setEditingGoalId(null)}
                              >
                                ביטול
                              </Button>
                              <Button
                                size="sm"
                                onClick={() => {
                                  void handleSaveEditPersonalGoal(goal.id);
                                }}
                              >
                                שמור
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-[15px] font-medium leading-6 text-ink-primary">
                              {goal.content}
                            </p>
                            <div className="flex shrink-0 items-center gap-1">
                              <Tooltip content="עריכה">
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  aria-label="ערוך יעד"
                                  onClick={() => {
                                    setEditingGoalId(goal.id);
                                    setEditingGoalText(goal.content);
                                  }}
                                >
                                  <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                </Button>
                              </Tooltip>
                              <Tooltip content="מחיקה">
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  aria-label="מחק יעד"
                                  onClick={() => {
                                    void handleDeletePersonalGoal(goal.id);
                                  }}
                                >
                                  <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                </Button>
                              </Tooltip>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              </CardContent>
            </Card>
          )}
          {isFacilitator ? (
            <div className="space-y-2">
              {eventRow.stage1_prompt && <details className="table-details">
                <summary>השאלה לדיון<ChevronDown aria-hidden="true" /></summary>
                <p className="px-4 pb-4">{eventRow.stage1_prompt}</p>
              </details>}
              <details className="table-details">
              <summary>משתתפי השולחן ({participants.length})<ChevronDown aria-hidden="true" /></summary>
              <div className="space-y-2 px-4 pb-4">
                  {participants.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-xl border border-border-subtle px-3.5 py-2.5 text-sm"
                    >
                      <span className="font-medium text-ink-primary">{getParticipantName(p)}</span>
                      <StatusBadge tone="neutral" className="shrink-0">{privateCounts[p.id] === 1 ? 'יעד אחד' : `${privateCounts[p.id] ?? 0} יעדים`}</StatusBadge>
                    </div>
                  ))}
              </div>
              </details>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* שלב 2: איחוד יעדים בקבוצה (למנחה ולמשתתף) */}
      {/* ===================================================================== */}
      {tableRow.current_stage === 2 ? (
        <div className="space-y-4">
          <div className="space-y-4">
            {/* הצעה פתוחה ויעדים אישיים לשיתוף */}
            <div className="space-y-4">
              {hasProposal && (
              <Card>
                <CardHeader>
                  <CardTitle>ההצעה שעל השולחן</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                    <div className="space-y-2">
                      {proposalGoals.map((pg) => {
                        const author = participantMap.get(pg.author_participant_id);
                        const canReturn =
                          isFacilitator || pg.author_participant_id === actingParticipant?.id;
                        return (
                          <div
                            key={pg.id}
                            className="rounded-xl border border-action-border bg-action-soft/50 p-3 space-y-2"
                          >
                            <div className="text-xs font-medium text-action-primary">
                              {author ? getParticipantName(author) : 'משתתף'}
                              {pg.is_proposal_starter ? ' • פתח את ההצעה' : ' • צורף כדומה'}
                            </div>
                            <p className="text-[15px] font-medium text-ink-primary">{pg.content}</p>
                            <div className="flex flex-wrap items-center gap-2">
                              {isFacilitator ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setMergeTitleInput(pg.content)}
                                >
                                  <CopyCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                  <span>בחירת הנוסח</span>
                                </Button>
                              ) : null}

                              {canReturn ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    void handleReturnGoalToPrivate(pg);
                                  }}
                                >
                                  <Undo2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                  <span>החזר לפרטי</span>
                                </Button>
                              ) : null}

                              {isFacilitator && groupGoals.length > 0 ? (
                                <select
                                  defaultValue=""
                                  onChange={(e) => {
                                    if (e.target.value) {
                                      void handleMoveGoalToUnified(pg, e.target.value);
                                    }
                                  }}
                                  aria-label="העברה ליעד משותף אחר"
                                  className="min-h-11 rounded-lg border border-border-subtle bg-surface px-2 text-sm text-ink-primary"
                                >
                                  <option value="">העבר ליעד אחוד אחר...</option>
                                  {groupGoals.map((gg) => (
                                    <option key={gg.id} value={gg.id}>
                                      {gg.title.slice(0, 38)}
                                    </option>
                                  ))}
                                </select>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                  {isFacilitator && proposalGoals.length > 0 ? (
                    <form
                      onSubmit={handleSaveProposalAsUnifiedGoal}
                      className="space-y-2.5 border-t border-border-subtle pt-3"
                    >
                      <Textarea
                        label="הנוסח המשותף"
                        rows={2}
                        value={mergeTitleInput}
                        onChange={(e) => setMergeTitleInput(e.target.value)}
                        placeholder={proposalGoals.find((g) => g.is_proposal_starter)?.content ?? proposalGoals[0].content}
                      />
                      <Button type="submit" className="w-full" loading={busy}>
                        <Save className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                        <span>שמירה ומעבר לתור הבא</span>
                      </Button>
                    </form>
                  ) : null}
                </CardContent>
              </Card>
              )}

              {/* היעדים הפרטיים של המשתמש הפעיל בלבד */}
              {actingParticipant && (!isFacilitator || proxy || (myPrivateGoals.length > 0 && (canOpenProposal || hasProposal))) ? (
                <Card>
                  <CardHeader>
                    <CardTitle>
                      {proxy ? `היעדים של ${getParticipantName(actingParticipant)}` : 'היעדים שלי'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {myPrivateGoals.length === 0 ? (
                      <p className="text-sm text-ink-secondary">
                        אין עוד יעדים אישיים לשיתוף.
                      </p>
                    ) : (
                      myPrivateGoals.map((pg) => (
                        <div
                          key={pg.id}
                          className="rounded-xl border border-border-subtle p-3 space-y-2"
                        >
                          {editingGoalId === pg.id ? (
                            <div className="space-y-2">
                              <Input
                                value={editingGoalText}
                                onChange={(e) => setEditingGoalText(e.target.value)}
                              />
                              <div className="flex justify-end gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setEditingGoalId(null)}
                                >
                                  ביטול
                                </Button>
                                <Button
                                  size="sm"
                                  onClick={() => {
                                    void handleSaveEditPersonalGoal(pg.id);
                                  }}
                                >
                                  שמור
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <p className="text-[15px] font-medium text-ink-primary">{pg.content}</p>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                {canOpenProposal ? (
                                  <Button
                                    size="sm"
                                    onClick={() => {
                                      void handlePresentToAll(pg);
                                    }}
                                  >
                                    <Share2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                    <span>שיתוף בשולחן</span>
                                  </Button>
                                ) : hasProposal ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      void handlePresentToAll(pg);
                                    }}
                                  >
                                    <GitMerge className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                    <span>צירוף להצעה</span>
                                  </Button>
                                ) : null}

                                <div className="flex items-center gap-1">
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    aria-label="ערוך יעד"
                                    onClick={() => {
                                      setEditingGoalId(pg.id);
                                      setEditingGoalText(pg.content);
                                    }}
                                  >
                                    <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    aria-label="מחק יעד"
                                    onClick={() => {
                                      void handleDeletePersonalGoal(pg.id);
                                    }}
                                  >
                                    <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                  </Button>
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              ) : null}
            </div>

            {/* היעדים המשותפים שכבר נשמרו */}
            {groupGoals.length > 0 && (
            <div>
              <Card>
                <CardHeader>
                  <CardTitle>היעדים המשותפים ({groupGoals.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {groupGoals.map((gg, idx) => {
                      const members = personalGoals.filter(
                        (pg) => pg.group_unified_goal_id === gg.id,
                      );
                      return (
                        <CompactGoalRow
                          key={gg.id}
                          title={`${idx + 1}. ${gg.title}`}
                          primaryMetric={`${members.length} ניסוחים`}
                        >
                          <div className="space-y-3">
                            {isFacilitator ? (
                              editingUnifiedId === gg.id ? (
                                <div className="flex flex-wrap items-end gap-2">
                                  <Input
                                    value={editingUnifiedTitle}
                                    onChange={(e) => setEditingUnifiedTitle(e.target.value)}
                                  />
                                  <Button
                                    size="sm"
                                    onClick={() => {
                                      void handleSaveUnifiedGoalTitle(gg.id);
                                    }}
                                  >
                                    שמור
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setEditingUnifiedId(null)}
                                  >
                                    ביטול
                                  </Button>
                                </div>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setEditingUnifiedId(gg.id);
                                    setEditingUnifiedTitle(gg.title);
                                  }}
                                >
                                  <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                  <span>ערוך כותרת</span>
                                </Button>
                              )
                            ) : null}

                            {members.map((mr) => {
                              const author = participantMap.get(mr.author_participant_id);
                              return (
                                <div
                                  key={mr.id}
                                  className="rounded-lg border border-border-subtle bg-surface p-2.5 space-y-2"
                                >
                                  <div className="text-sm text-ink-primary">
                                    <span className="font-medium text-action-primary">
                                      {author ? getParticipantName(author) : 'משתתף'}:{' '}
                                    </span>
                                    <span>{mr.content}</span>
                                  </div>

                                  {isFacilitator ? (
                                    <div className="flex flex-wrap items-center gap-2">
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => {
                                          void handleReturnGoalToPrivate(mr);
                                        }}
                                      >
                                        <Undo2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                                        <span>החזר לפרטי</span>
                                      </Button>
                                      {groupGoals.length > 1 ? (
                                        <select
                                          defaultValue=""
                                          onChange={(e) => {
                                            if (e.target.value) {
                                              void handleMoveGoalToUnified(mr, e.target.value);
                                            }
                                          }}
                                          aria-label="העברה ליעד משותף אחר"
                                          className="min-h-11 rounded-lg border border-border-subtle bg-surface px-2 text-sm text-ink-primary"
                                        >
                                          <option value="">העבר ליעד אחוד אחר...</option>
                                          {groupGoals
                                            .filter((other) => other.id !== gg.id)
                                            .map((other) => (
                                              <option key={other.id} value={other.id}>
                                                {other.title.slice(0, 38)}
                                              </option>
                                            ))}
                                        </select>
                                      ) : null}
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </CompactGoalRow>
                      );
                    })}
                </CardContent>
              </Card>
            </div>
            )}
          </div>
          {isFacilitator && (
            <details className="table-details">
              <summary>סדר התורות<ChevronDown aria-hidden="true" /></summary>
              <div className="space-y-3 px-4 pb-4">
                <Button size="sm" variant="outline" onClick={() => void handleToggleOpenRoundMode()}>
                  {tableRow.open_round_mode ? 'חזרה לסבב לפי תור' : 'פתיחת סבב חופשי'}
                </Button>
                <p className="text-sm text-ink-secondary">בחירת המשתתף שיציג עכשיו</p>
                <div className="flex flex-wrap gap-2">
                  {participants.map((p) => {
                    const isTurn = activeTurnParticipant?.id === p.id;
                    const doneRound = p.presented_in_round >= tableRow.round_number;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          void handleGrantManualTurn(p.id);
                        }}
                        className={`flex min-h-11 max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm transition ${
                          isTurn
                            ? 'border-action-primary bg-action-primary font-medium text-on-canopy'
                            : doneRound
                              ? 'border-success-border bg-success-soft text-success-ink'
                              : 'border-border-subtle bg-surface text-ink-primary hover:border-action-primary'
                        }`}
                      >
                        <span className="min-w-0 [overflow-wrap:anywhere]">{getParticipantName(p)}</span>
                        <span className="text-xs opacity-80">({privateCounts[p.id] ?? 0})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </details>
          )}

        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* שלב 3: הצבעה בקבוצה ותוצאות השולחן */}
      {/* ===================================================================== */}
      {tableRow.current_stage === 3 ? (
        <div className="space-y-4">
          {/* למשתתף (או מנחה הפועל בשם משתתף ללא טלפון): ממשק ההצבעה או צפייה בתוצאות לאחר נעילה */}
          {actingParticipant && (!isFacilitator || (proxy && !tableRow.voting_locked)) ? (
            <Card className={isFacilitator ? '' : 'mx-auto max-w-2xl'}>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-5 w-5 text-action-primary" strokeWidth={1.75} aria-hidden="true" />
                  <CardTitle>
                    {tableRow.voting_locked
                      ? 'תוצאות ההצבעה בשולחן'
                      : `הצבעה אישית – ${getParticipantName(actingParticipant)}`}
                  </CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                {tableRow.voting_locked && !isFacilitator ? (
                  <div className="space-y-2.5">
                    {rankedResults.goals.map((g) => (
                      <CompactGoalRow
                        key={g.id}
                        title={`${g.rank}. ${g.title}`}
                        primaryMetric={`${g.totalPoints} נק׳ • ${g.votersCount} מצביעים`}
                      >
                        <div className="flex flex-wrap gap-1.5">
                          <StrengthBadge level={g.strengthLevel} />
                          {g.votes
                            .slice()
                            .sort((a, b) => b.points - a.points)
                            .map((v) => (
                              <StatusBadge key={v.voterParticipantId} tone="neutral">
                                {v.voterName}: {v.points} נק׳
                              </StatusBadge>
                            ))}
                        </div>
                      </CompactGoalRow>
                    ))}
                  </div>
                ) : (
                  <MobileVotingPanel
                    key={actingParticipant.id}
                    goals={votableGoals}
                    requiredVotesCount={eventRow.votes_per_participant}
                    selectedGoalIds={selectedVoteIds}
                    onChangeSelectedGoalIds={setSelectedVoteIds}
                    onSubmitBallot={handleSubmitBallot}
                    votingLocked={tableRow.voting_locked}
                    submitting={submittingBallot}
                    error={ballotError}
                    alreadySubmitted={savedVoteIds.length > 0}
                    hasUnsavedChanges={JSON.stringify(savedVoteIds) !== JSON.stringify(selectedVoteIds)}
                    actingParticipantName={getParticipantName(actingParticipant)}
                  />
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* למנחה: בקרת הצבעה ותוצאות השולחן */}
          {isFacilitator ? (
            <Card>
              <CardHeader>
                <CardTitle>דירוג היעדים בשולחן</CardTitle>
                <CardDescription>עד {eventRow.advancing_goals_per_group} יעדים יעלו לאיחוד בין השולחנות.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {rankedResults.hasTieAtCutoff ? (
                  <div className="rounded-xl border border-warning-border bg-warning-soft px-3.5 py-2.5 text-sm text-warning-ink">
                    זוהה תיקו בדירוג סביב המקום ה-{eventRow.advancing_goals_per_group}. באפשרותך לסמן
                    ידנית אילו מהיעדים שבתיקו עולים לשלב 4.
                  </div>
                ) : null}

                {rankedResults.goals.map((g) => (
                  <CompactGoalRow
                    key={g.id}
                    title={`${g.rank}. ${g.title}`}
                    primaryMetric={`${g.totalPoints} נק׳ · ${g.votersCount} מצביעים${g.advancesToStage4 ? ' · עולה לשלב 4' : ''}`}
                  >
                    <div className="space-y-3">
                      <StrengthBadge level={g.strengthLevel} />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-ink-secondary">
                          מציעים: {g.authors.map((a) => a.name).join(', ') || 'ללא'}
                        </div>
                        <Button
                          size="sm"
                          variant={g.advancesToStage4 ? 'primary' : 'outline'}
                          onClick={() => {
                            void handleToggleAdvancesToStage4(g.id, !g.advancesToStage4);
                          }}
                        >
                          <ArrowLeftRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          <span>
                            {g.advancesToStage4 ? 'מסומן כעולה לשלב 4' : 'העלה לשלב 4'}
                          </span>
                        </Button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-7">
                        {Array.from(
                          { length: rankedResults.maxPointsPerVote },
                          (_, i) => rankedResults.maxPointsPerVote - i,
                        ).map((pt) => (
                          <div
                            key={pt}
                            className="rounded-lg border border-border-subtle bg-surface px-2 py-1.5 text-center"
                          >
                            <div className="text-xs text-ink-secondary">ציון {pt}</div>
                            <div className="text-sm font-semibold text-ink-primary">
                              {g.distribution[pt] ?? 0}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {g.votes
                          .slice()
                          .sort((a, b) => b.points - a.points)
                          .map((v) => (
                            <StatusBadge key={v.voterParticipantId} tone="neutral">
                              {v.voterName}: {v.points} נק׳
                            </StatusBadge>
                          ))}
                      </div>
                    </div>
                  </CompactGoalRow>
                ))}
              </CardContent>
            </Card>
          ) : null}

        </div>
      ) : null}

      <AccessShareModal
        open={showQrModal}
        onClose={() => setShowQrModal(false)}
        title={`${tableRow.name} – צירוף משתתפים`}
        subtitle={eventRow.title}
        code={tableRow.participant_join_code}
        joinUrl={buildJoinUrl({ token: tableRow.participant_join_token })}
        roleLabel="משתתף בשולחן"
      />
    </div>
  );
}
