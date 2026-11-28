-- First admins are appointed by an operator to verified Auth accounts.
revoke all on function public.claim_initial_super_admin() from public, anon, authenticated;

-- Supabase projects can opt out of automatic Data API grants. Keep grants
-- explicit and apply them only to application tables covered by RLS.
revoke all on public.profiles, public.organizations, public.events,
  public.event_managers, public.event_tables, public.event_participants,
  public.personal_goals, public.group_unified_goals, public.group_votes,
  public.inter_group_unified_goals from public, anon, authenticated;

grant select (id) on public.events, public.event_managers to anon;
grant select on public.profiles to authenticated;
grant update (display_name_he, name_confirmed, system_role) on public.profiles to authenticated;
grant select, insert, update, delete on public.organizations, public.event_managers,
  public.event_participants, public.personal_goals, public.group_unified_goals,
  public.group_votes, public.inter_group_unified_goals to authenticated;

grant select (id, organization_id, title, event_date, status, votes_per_participant,
  advancing_goals_per_group, stage1_prompt, allow_quick_join,
  allow_participant_table_switch, participant_lobby_code, participant_lobby_token,
  created_by, created_at) on public.events to authenticated;
grant insert, delete on public.events to authenticated;
grant update (title, event_date, status, votes_per_participant, advancing_goals_per_group,
  stage1_prompt, allow_quick_join, allow_participant_table_switch) on public.events to authenticated;

grant select (id, event_id, table_number, name, current_stage, round_number,
  active_turn_participant_id, has_presented_in_turn, open_round_mode, voting_locked,
  participant_join_code, participant_join_token, created_at) on public.event_tables to authenticated;
grant insert, delete on public.event_tables to authenticated;
grant update (name, current_stage, round_number, active_turn_participant_id,
  has_presented_in_turn, open_round_mode, voting_locked) on public.event_tables to authenticated;

create or replace function public.is_event_manager(p_event_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.event_managers em
    join auth.users u on u.id = auth.uid() and u.email_confirmed_at is not null
    where em.event_id = p_event_id
      and (em.user_id = u.id or (
        em.user_id is null and lower(btrim(em.invited_email)) = lower(btrim(u.email))
      ))
  );
$$;

create or replace function public.read_events(p_event_id uuid default null)
returns setof public.events
language sql stable security definer set search_path = ''
as $$
  select e.id, e.organization_id, e.title, e.event_date, e.status,
    e.votes_per_participant, e.advancing_goals_per_group, e.created_by, e.created_at,
    e.stage1_prompt, e.allow_quick_join, e.allow_participant_table_switch,
    e.participant_lobby_code, e.participant_lobby_token,
    case when access.can_manage then e.manager_join_code else '' end,
    case when access.can_manage then e.manager_join_token else '' end
  from public.events e
  cross join lateral (select public.is_super_admin() or public.is_event_manager(e.id) as can_manage) access
  where auth.uid() is not null
    and (p_event_id is null or e.id = p_event_id)
    and (access.can_manage or public.is_event_member(e.id));
$$;

create or replace function public.read_event_tables(p_event_id uuid default null, p_table_id uuid default null)
returns setof public.event_tables
language sql stable security definer set search_path = ''
as $$
  select t.id, t.event_id, t.table_number, t.name, t.current_stage, t.round_number,
    t.active_turn_participant_id, t.has_presented_in_turn, t.open_round_mode,
    t.voting_locked, t.participant_join_code, t.participant_join_token,
    case when access.can_manage then t.facilitator_join_code else '' end,
    case when access.can_manage then t.facilitator_join_token else '' end,
    t.created_at
  from public.event_tables t
  cross join lateral (select public.is_super_admin() or public.is_event_manager(t.event_id) as can_manage) access
  where auth.uid() is not null
    and (p_event_id is not null or p_table_id is not null)
    and (p_event_id is null or t.event_id = p_event_id)
    and (p_table_id is null or t.id = p_table_id)
    and (access.can_manage or public.is_table_member(t.id) or public.is_event_facilitator(t.event_id));
$$;

revoke all on function public.read_events(uuid), public.read_event_tables(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.read_events(uuid), public.read_event_tables(uuid, uuid)
  to authenticated;

-- The client refreshes data from the above functions on Realtime changes.
-- Keep credentials out of the published rows, including update payloads.
alter table public.events replica identity default;
alter table public.event_tables replica identity default;
do $$
begin
  if exists (select from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime drop table public.events, public.event_tables;
    alter publication supabase_realtime add table public.events (id), public.event_tables (id, event_id);
  end if;
end;
$$;
