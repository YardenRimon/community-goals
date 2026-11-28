-- Keep table actions atomic and allow managers to assist manual participants.
create or replace function public.is_manual_participant_in_facilitated_table(p_participant_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.event_participants p
    join public.event_tables t on t.id = p.table_id and t.event_id = p.event_id
    where p.id = p_participant_id and p.user_id is null
      and p.manual_display_name is not null
      and (public.is_table_facilitator(t.id) or public.is_event_manager(t.event_id) or public.is_super_admin())
  );
$$;

create or replace function public.can_manage_table_goals(p_table_id uuid, p_event_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_table_facilitator(p_table_id)
    or public.is_event_manager(p_event_id)
    or public.is_super_admin();
$$;
revoke all on function public.can_manage_table_goals(uuid, uuid) from public, anon, authenticated;

create or replace function public.present_personal_goal(p_goal_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  goal public.personal_goals%rowtype;
  tbl public.event_tables%rowtype;
  turn_id uuid;
  starts_proposal boolean;
begin
  select t.* into tbl
  from public.event_tables t
  join public.events e on e.id = t.event_id
  join public.personal_goals g on g.table_id = t.id and g.event_id = t.event_id
  where g.id = p_goal_id and e.status = 'active'
  for update of t;

  select * into goal from public.personal_goals where id = p_goal_id;
  if tbl.id is null or tbl.current_stage <> 2 or goal.box_state is distinct from 'private'
    or not (public.is_own_participant(goal.author_participant_id)
      or public.is_manual_participant_in_facilitated_table(goal.author_participant_id)) then
    raise exception 'היעד אינו זמין להצגה בשלב הנוכחי.';
  end if;

  starts_proposal := not exists (
    select 1 from public.personal_goals where table_id = tbl.id and box_state = 'proposal'
  );
  if starts_proposal then
    select p.id into turn_id
    from public.event_participants p where p.table_id = tbl.id
    order by (p.id = tbl.active_turn_participant_id) desc nulls last, p.turn_order, p.joined_at, p.id limit 1;

    if not tbl.open_round_mode and (turn_id is distinct from goal.author_participant_id or tbl.has_presented_in_turn) then
      raise exception 'אפשר לפתוח הצעה חדשה כשהתור שלך מגיע.';
    end if;
  end if;

  update public.personal_goals
  set box_state = 'proposal', is_proposal_starter = starts_proposal
  where id = goal.id;
  if starts_proposal then
    update public.event_tables set has_presented_in_turn = true where id = tbl.id;
  end if;
  return starts_proposal;
end;
$$;

create or replace function public.return_personal_goal_to_private(p_goal_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  goal public.personal_goals%rowtype;
  tbl public.event_tables%rowtype;
begin
  select t.* into tbl
  from public.event_tables t
  join public.events e on e.id = t.event_id
  join public.personal_goals g on g.table_id = t.id and g.event_id = t.event_id
  where g.id = p_goal_id and e.status = 'active'
  for update of t;

  select * into goal from public.personal_goals where id = p_goal_id;
  if tbl.id is null or goal.id is null or tbl.current_stage <> 2 or tbl.voting_locked
    or goal.box_state not in ('proposal', 'unified')
    or not (public.can_manage_table_goals(tbl.id, tbl.event_id)
      or (goal.box_state = 'proposal' and public.is_own_participant(goal.author_participant_id))) then
    raise exception 'אין הרשאה להחזיר יעד זה לפרטי בשלב הנוכחי.';
  end if;

  update public.personal_goals
  set box_state = 'private', is_proposal_starter = false, group_unified_goal_id = null
  where id = p_goal_id;

  if goal.box_state = 'proposal' and not exists (
    select 1 from public.personal_goals where table_id = tbl.id and box_state = 'proposal'
  ) then
    update public.event_tables set has_presented_in_turn = false where id = tbl.id;
  end if;

  if goal.group_unified_goal_id is not null then
    delete from public.group_unified_goals g
    where g.id = goal.group_unified_goal_id and g.table_id = tbl.id
      and not exists (select 1 from public.personal_goals p where p.group_unified_goal_id = g.id)
      and not exists (select 1 from public.group_votes v where v.group_unified_goal_id = g.id);
  end if;
end;
$$;

create or replace function public.advance_table_turn(p_table_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  tbl public.event_tables%rowtype;
  active public.event_participants%rowtype;
  next_id uuid;
  next_round int;
begin
  select t.* into tbl
  from public.event_tables t join public.events e on e.id = t.event_id
  where t.id = p_table_id and e.status = 'active'
  for update of t;

  select p.* into active from public.event_participants p where p.table_id = p_table_id
  order by (p.id = tbl.active_turn_participant_id) desc nulls last, p.turn_order, p.joined_at, p.id limit 1;

  if tbl.id is null or tbl.current_stage <> 2 or active.id is null
    or not (public.can_manage_table_goals(tbl.id, tbl.event_id) or public.is_own_participant(active.id)) then
    raise exception 'רק המשתתף שתורו הגיע או מנחה השולחן יכולים להעביר תור.';
  end if;

  if exists (select 1 from public.personal_goals where table_id = tbl.id and box_state = 'proposal') then
    raise exception 'יש לסיים את ההצעה הפתוחה לפני שמעבירים תור.';
  end if;

  update public.event_participants set presented_in_round = tbl.round_number where id = active.id;

  select p.id, case when p.presented_in_round < tbl.round_number then tbl.round_number else tbl.round_number + 1 end
  into next_id, next_round
  from public.event_participants p
  where p.table_id = tbl.id
    and exists (select 1 from public.personal_goals g where g.author_participant_id = p.id and g.table_id = tbl.id and g.box_state = 'private')
  order by (p.presented_in_round < tbl.round_number) desc,
    ((p.turn_order, p.joined_at, p.id) > (active.turn_order, active.joined_at, active.id)) desc,
    p.turn_order, p.joined_at, p.id limit 1;

  update public.event_tables
  set round_number = coalesce(next_round, tbl.round_number + 1),
      active_turn_participant_id = coalesce(next_id, active.id),
      has_presented_in_turn = false
  where id = tbl.id;
end;
$$;

create or replace function public.merge_table_proposal(p_table_id uuid, p_title text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  tbl public.event_tables%rowtype;
  new_id uuid;
  title_text text;
begin
  select t.* into tbl
  from public.event_tables t join public.events e on e.id = t.event_id
  where t.id = p_table_id and e.status = 'active'
  for update of t;

  if tbl.id is null or tbl.current_stage <> 2 or tbl.voting_locked
    or not public.can_manage_table_goals(tbl.id, tbl.event_id) then
    raise exception 'אין הרשאה לאחד יעדים בשולחן בשלב הנוכחי.';
  end if;

  select coalesce(nullif(btrim(p_title), ''), g.content) into title_text
  from public.personal_goals g
  where g.table_id = tbl.id and g.box_state = 'proposal'
  order by g.is_proposal_starter desc, g.created_at, g.id limit 1;
  if title_text is null then
    raise exception 'אין כרגע יעדים בתיבת ההצעה לאיחוד.';
  end if;

  insert into public.group_unified_goals (event_id, table_id, title)
  values (tbl.event_id, tbl.id, title_text) returning id into new_id;
  update public.personal_goals
  set box_state = 'unified', is_proposal_starter = false, group_unified_goal_id = new_id
  where table_id = tbl.id and box_state = 'proposal';

  perform public.advance_table_turn(tbl.id);
  return new_id;
end;
$$;

revoke all on function public.present_personal_goal(uuid), public.return_personal_goal_to_private(uuid),
  public.advance_table_turn(uuid), public.merge_table_proposal(uuid, text)
from public, anon, authenticated;
grant execute on function public.present_personal_goal(uuid), public.return_personal_goal_to_private(uuid),
  public.advance_table_turn(uuid), public.merge_table_proposal(uuid, text)
to authenticated;

-- Application clients cast ballots through the validated function below.
revoke insert, update, delete on public.group_votes from anon, authenticated;

create or replace function public.submit_table_ballot(
  p_table_id uuid,
  p_voter_participant_id uuid,
  p_ranked_goal_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_event_id uuid;
  v_voting_locked boolean;
  v_stage int;
  v_status text;
  v_votes_limit int;
  v_available_goals int;
  v_required_count int;
  v_idx int;
  v_goal_id uuid;
begin
  if v_user_id is null then
    raise exception 'נדרשת התחברות למערכת';
  end if;

  select et.event_id, et.voting_locked, e.votes_per_participant, et.current_stage, e.status
  into v_event_id, v_voting_locked, v_votes_limit, v_stage, v_status
  from public.event_tables et
  join public.events e on e.id = et.event_id
  where et.id = p_table_id
  for update of et;

  if not found then
    raise exception 'השולחן לא נמצא';
  end if;

  if v_voting_locked or v_stage <> 3 or v_status <> 'active' then
    raise exception 'ההצבעה בשולחן אינה פתוחה.';
  end if;

  if not exists (
    select 1 from public.event_participants ep
    where ep.id = p_voter_participant_id
      and ep.table_id = p_table_id and ep.event_id = v_event_id
      and (ep.user_id = v_user_id or public.is_manual_participant_in_facilitated_table(ep.id))
  ) then
    raise exception 'אפשר להצביע רק עבור חשבונך או עבור משתתף ללא טלפון שקיבלת הרשאה לייצג.';
  end if;

  select count(*)
  into v_available_goals
  from public.group_unified_goals gug
  where gug.table_id = p_table_id;

  if v_available_goals = 0 then
    raise exception 'אין יעדים מאוחדים להצבעה בשולחן זה';
  end if;

  v_required_count := least(v_votes_limit, v_available_goals);

  if coalesce(array_length(p_ranked_goal_ids, 1), 0) <> v_required_count then
    raise exception 'יש לדרג % יעדים בדיוק', v_required_count;
  end if;

  if (select count(distinct x) from unnest(p_ranked_goal_ids) as x) <> v_required_count then
    raise exception 'אסור לבחור את אותו יעד פעמיים בדירוג';
  end if;

  if exists (
    select 1
    from unnest(p_ranked_goal_ids) as gid
    where not exists (
      select 1 from public.group_unified_goals gug
      where gug.id = gid and gug.table_id = p_table_id
    )
  ) then
    raise exception 'אחד היעדים שנבחרו אינו שייך לשולחן זה';
  end if;

  delete from public.group_votes
  where table_id = p_table_id
    and voter_participant_id = p_voter_participant_id;

  for v_idx in 1..v_required_count loop
    v_goal_id := p_ranked_goal_ids[v_idx];
    insert into public.group_votes (
      event_id,
      table_id,
      voter_participant_id,
      group_unified_goal_id,
      rank_position,
      points
    )
    values (
      v_event_id,
      p_table_id,
      p_voter_participant_id,
      v_goal_id,
      v_idx,
      v_required_count - v_idx + 1
    );
  end loop;
end;
$$;


create or replace function public.join_with_access(
  p_code text default null,
  p_token text default null
)
returns table (
  target_type text,
  event_id uuid,
  table_id uuid,
  role_assigned text
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_user_id uuid := auth.uid();
  v_is_anon boolean := coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
  v_preview record;
  v_next_turn int;
begin
  if v_user_id is null then
    raise exception 'נדרשת התחברות למערכת לפני הצטרפות';
  end if;

  select * into v_preview
  from public.preview_join_target(p_code, p_token)
  limit 1;

  if v_is_anon and (
    not coalesce(v_preview.allow_quick_join, false)
    or v_preview.target_type in ('event_manager', 'table_facilitator')
  ) then
    raise exception 'נדרשת התחברות עם חשבון מזוהה ליעד הצטרפות זה.';
  end if;

  if v_preview.event_status = 'draft' then
    raise exception 'האירוע עדיין לא פתוח להצטרפות.';
  end if;

  if v_preview.event_status = 'locked' then
    if public.is_super_admin() or public.is_event_manager(v_preview.event_id) then
      return query select 'event_manager'::text, v_preview.event_id, null::uuid, 'event_manager'::text;
      return;
    end if;

    if not public.is_event_member(v_preview.event_id) then
      raise exception 'האירוע נעול להצטרפות. פנה למנהל האירוע.';
    end if;
    return query select 'event_lobby'::text, v_preview.event_id, null::uuid, 'participant'::text;
    return;
  end if;

  if v_preview.target_type = 'event_manager' then
    if v_is_anon then
      raise exception 'נדרשת התחברות עם אימייל או Google לתפקיד מנהל אירוע';
    end if;

    insert into public.event_managers (event_id, user_id, added_by)
    values (v_preview.event_id, v_user_id, v_user_id)
    on conflict (event_id, user_id) where user_id is not null do nothing;

    return query select
      v_preview.target_type,
      v_preview.event_id,
      null::uuid,
      'event_manager'::text;
    return;
  end if;

  if v_preview.target_type = 'event_lobby' then
    insert into public.event_participants (event_id, table_id, user_id, table_role, turn_order)
    values (v_preview.event_id, null, v_user_id, 'participant', 0)
    on conflict (event_id, user_id) do nothing;

    return query
    select
      case when ep.table_id is null then 'event_lobby' else 'table_participant' end,
      ep.event_id,
      ep.table_id,
      ep.table_role
    from public.event_participants ep
    where ep.event_id = v_preview.event_id
      and ep.user_id = v_user_id
    limit 1;
    return;
  end if;

  -- table_participant or table_facilitator
  select coalesce(max(ep.turn_order), 0) + 1
  into v_next_turn
  from public.event_participants ep
  where ep.table_id = v_preview.table_id;

  insert into public.event_participants (event_id, table_id, user_id, table_role, turn_order)
  values (
    v_preview.event_id,
    v_preview.table_id,
    v_user_id,
    case when v_preview.target_type = 'table_facilitator' then 'facilitator' else 'participant' end,
    v_next_turn
  )
  on conflict (event_id, user_id) do update
    set table_id = excluded.table_id,
        table_role = case
          when excluded.table_role = 'facilitator' then 'facilitator'
          when public.event_participants.table_id = excluded.table_id and public.event_participants.table_role = 'facilitator' then 'facilitator'
          else 'participant'
        end,
        turn_order = case
          when public.event_participants.table_id = excluded.table_id then public.event_participants.turn_order
          else excluded.turn_order
        end;

  return query
  select
    v_preview.target_type,
    ep.event_id,
    ep.table_id,
    ep.table_role
  from public.event_participants ep
  where ep.event_id = v_preview.event_id
    and ep.user_id = v_user_id
  limit 1;
end;
$$;


-- The older entry point did not understand the event-level guest setting.
revoke execute on function public.join_table_with_access(text, text) from public, anon, authenticated;

create or replace function public.set_table_voting_lock(p_table_id uuid, p_locked boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  tbl public.event_tables%rowtype;
  advancing_limit int;
  max_points int;
begin
  select t.* into tbl
  from public.event_tables t join public.events e on e.id = t.event_id
  where t.id = p_table_id and e.status = 'active'
  for update of t;
  if tbl.id is null or tbl.current_stage <> 3 or p_locked is null
    or not public.can_manage_table_goals(tbl.id, tbl.event_id) then
    raise exception 'אין הרשאה לשנות את נעילת ההצבעה בשלב הנוכחי.';
  end if;

  update public.event_tables set voting_locked = p_locked where id = tbl.id;
  if not p_locked then return; end if;

  select e.advancing_goals_per_group,
    least(e.votes_per_participant, greatest(1, (select count(*)::int from public.group_unified_goals g where g.table_id = tbl.id)))
  into advancing_limit, max_points from public.events e where e.id = tbl.event_id;

  with scores as (
    select g.id, g.title, coalesce(sum(v.points), 0) as total_points, count(v.id) as voters,
      array(
        select (select count(*) from public.group_votes w where w.group_unified_goal_id = g.id and w.points = s.points)
        from generate_series(max_points, 1, -1) as s(points) order by s.points desc
      ) as distribution
    from public.group_unified_goals g
    left join public.group_votes v on v.group_unified_goal_id = g.id
    where g.table_id = tbl.id group by g.id, g.title
  ), ranked as (
    select id, row_number() over (order by total_points desc, voters desc, distribution desc, title, id) as place
    from scores
  )
  update public.group_unified_goals g
  set advances_to_stage4 = (r.place <= advancing_limit)
  from ranked r where g.id = r.id;
end;
$$;
revoke all on function public.set_table_voting_lock(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_table_voting_lock(uuid, boolean) to authenticated;

create or replace function public.prevent_past_event_date_changes()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.event_date is distinct from old.event_date
    and (old.status = 'locked' or old.event_date < (now() at time zone 'Asia/Jerusalem')::date) then
    raise exception 'אין לשנות תאריך של אירוע שעבר או ננעל.';
  end if;
  return new;
end;
$$;
create or replace trigger trg_prevent_past_event_date_changes
before update of event_date on public.events
for each row execute function public.prevent_past_event_date_changes();

drop policy if exists "group_votes_select_member_facilitator_or_admin" on public.group_votes;
create policy "group_votes_select_after_lock_or_own_or_manager"
on public.group_votes for select to authenticated
using (
  public.is_super_admin()
  or public.is_event_manager(event_id)
  or public.is_table_facilitator(table_id)
  or public.is_own_participant(voter_participant_id)
  or (
    public.is_table_member(table_id)
    and exists (select 1 from public.event_tables t where t.id = group_votes.table_id and t.voting_locked)
  )
  or (
    public.is_event_facilitator(event_id)
    and exists (select 1 from public.event_tables t where t.id = group_votes.table_id and t.voting_locked)
  )
);

create or replace function public.read_published_event_results(p_event_id uuid)
returns table (
  id uuid,
  table_id uuid,
  table_number int,
  table_name text,
  title text,
  inter_group_unified_goal_id uuid,
  points_earned bigint,
  voters_count bigint,
  table_voters_total bigint,
  table_max_points_per_goal int
)
language sql stable security definer set search_path = ''
as $$
  select g.id, t.id, t.table_number, t.name, g.title, g.inter_group_unified_goal_id,
    coalesce(s.points, 0), s.voters, b.voters,
    least(e.votes_per_participant, (select count(*)::int from public.group_unified_goals candidates where candidates.table_id = t.id))
  from public.events e
  join public.event_tables t on t.event_id = e.id
  join public.group_unified_goals g on g.table_id = t.id and g.event_id = e.id
  join public.inter_group_unified_goals i on i.id = g.inter_group_unified_goal_id and i.event_id = e.id
  cross join lateral (
    select sum(v.points) as points, count(v.id) as voters
    from public.group_votes v where v.group_unified_goal_id = g.id and v.table_id = t.id
  ) s
  cross join lateral (
    select count(distinct v.voter_participant_id) as voters
    from public.group_votes v where v.table_id = t.id
  ) b
  where e.id = p_event_id and e.status = 'locked'
    and (public.is_event_member(e.id) or public.is_event_manager(e.id) or public.is_super_admin());
$$;
revoke all on function public.read_published_event_results(uuid) from public, anon, authenticated;
grant execute on function public.read_published_event_results(uuid) to authenticated;
