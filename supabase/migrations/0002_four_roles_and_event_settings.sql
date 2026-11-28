-- ============================================================================
-- Migration 0002: 4 רמות משתמשים, הגדרות אירוע, לובי/שולחנות והצבעה אטומית
-- פרויקט: פלטפורמה לניהול תהליך בחירת ואיחוד יעדים קהילתיים
-- ============================================================================

-- 1. הרחבת טבלת events בהגדרות אירוע ואמצעי גישה (לובי אירוע + מנהל אירוע)
alter table public.events
  add column if not exists stage1_prompt text not null default 'בעוד 8 חודשים, בראש השנה, נרים כוסית. נסחו בלשון הווה תודה על הישג קונקרטי שניתן לקלוט בחושים או לצלם במצלמה.',
  add column if not exists allow_quick_join boolean not null default true,
  add column if not exists allow_participant_table_switch boolean not null default false,
  add column if not exists participant_lobby_code text,
  add column if not exists participant_lobby_token text default encode(extensions.gen_random_bytes(8), 'hex'),
  add column if not exists manager_join_code text,
  add column if not exists manager_join_token text default encode(extensions.gen_random_bytes(10), 'hex');

update public.events
set
  participant_lobby_code = coalesce(participant_lobby_code, 'EV-' || upper(substr(replace(id::text, '-', ''), 1, 5))),
  participant_lobby_token = coalesce(participant_lobby_token, encode(extensions.gen_random_bytes(8), 'hex')),
  manager_join_code = coalesce(manager_join_code, 'MGR-' || upper(substr(replace(id::text, '-', ''), 1, 5))),
  manager_join_token = coalesce(manager_join_token, encode(extensions.gen_random_bytes(10), 'hex'));

alter table public.events
  alter column participant_lobby_code set not null,
  alter column participant_lobby_token set not null,
  alter column manager_join_code set not null,
  alter column manager_join_token set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'events_participant_lobby_code_key') then
    alter table public.events add constraint events_participant_lobby_code_key unique (participant_lobby_code);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'events_participant_lobby_token_key') then
    alter table public.events add constraint events_participant_lobby_token_key unique (participant_lobby_token);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'events_manager_join_code_key') then
    alter table public.events add constraint events_manager_join_code_key unique (manager_join_code);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'events_manager_join_token_key') then
    alter table public.events add constraint events_manager_join_token_key unique (manager_join_token);
  end if;
end $$;

-- 2. יצירת טבלת מנהלי אירוע (רמה 2: מנהל אירוע)
create table if not exists public.event_managers (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  invited_email text,
  added_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (user_id is not null or (invited_email is not null and btrim(invited_email) <> ''))
);

create unique index if not exists idx_event_managers_event_user
  on public.event_managers (event_id, user_id)
  where user_id is not null;

create unique index if not exists idx_event_managers_event_email
  on public.event_managers (event_id, lower(btrim(invited_email)))
  where invited_email is not null;

create index if not exists idx_event_managers_user_id on public.event_managers (user_id);

-- 3. תמיכה בלובי אירוע (משתתף באירוע שטרם שובץ לשולחן: table_id IS NULL)
alter table public.event_participants
  alter column table_id drop not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'event_participants_facilitator_requires_table_check') then
    alter table public.event_participants
      add constraint event_participants_facilitator_requires_table_check
      check (table_role = 'participant' or table_id is not null);
  end if;
end $$;

-- 4. גמישות במספר ההצבעות הניתן להגדרה באירוע (עד 15)
alter table public.group_votes
  drop constraint if exists group_votes_rank_position_check,
  drop constraint if exists group_votes_points_check;

alter table public.group_votes
  add constraint group_votes_rank_position_check check (rank_position between 1 and 15),
  add constraint group_votes_points_check check (points between 1 and 15);

-- 5. פונקציות עזר לאימות 4 רמות ההרשאה וסנכרון הזמנות מנהלי אירוע
create or replace function public.is_event_manager(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.event_managers em
    left join public.profiles pr on pr.id = auth.uid()
    where em.event_id = p_event_id
      and (
        em.user_id = auth.uid()
        or (
          em.invited_email is not null
          and lower(btrim(em.invited_email)) = lower(btrim(coalesce(pr.email, auth.jwt() ->> 'email', '')))
        )
      )
  );
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_default_name text;
begin
  v_default_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'משתתף חדש'
  );

  insert into public.profiles (id, email, display_name_he, name_confirmed, system_role)
  values (new.id, new.email, v_default_name, false, 'member')
  on conflict (id) do update
    set email = coalesce(excluded.email, public.profiles.email);

  if new.email is not null and btrim(new.email) <> '' then
    update public.event_managers
    set user_id = new.id
    where user_id is null
      and invited_email is not null
      and lower(btrim(invited_email)) = lower(btrim(new.email));
  end if;

  return new;
end;
$$;

create or replace function public.link_invited_event_managers_on_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is not null and btrim(new.email) <> '' then
    update public.event_managers
    set user_id = new.id
    where user_id is null
      and invited_email is not null
      and lower(btrim(invited_email)) = lower(btrim(new.email));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_link_invited_event_managers on public.profiles;
create trigger trg_link_invited_event_managers
  after insert or update of email on public.profiles
  for each row execute function public.link_invited_event_managers_on_profile();

create or replace function public.has_any_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.system_role = 'super_admin'
  );
$$;

create or replace function public.claim_initial_super_admin()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_is_anon boolean;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'נדרשת התחברות למערכת';
  end if;

  v_is_anon := coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
  if v_is_anon then
    raise exception 'משתמש אורח אינו יכול להפוך למנהל מערכת. יש להתחבר עם אימייל או Google.';
  end if;

  if exists (select 1 from public.profiles where system_role = 'super_admin') then
    raise exception 'כבר קיים מנהל מערכת ראשי';
  end if;

  update public.profiles
  set system_role = 'super_admin'
  where id = v_user_id;

  return true;
end;
$$;

-- 6. תצוגה מקדימה של יעד הצטרפות לפני התחברות (ללא חשיפת נתוני אירוע רגישים)
create or replace function public.preview_join_target(
  p_code text default null,
  p_token text default null
)
returns table (
  target_type text,
  event_id uuid,
  event_title text,
  event_status text,
  allow_quick_join boolean,
  table_id uuid,
  table_number int,
  table_name text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text := nullif(btrim(p_code), '');
  v_token text := nullif(btrim(p_token), '');
  v_ev public.events%rowtype;
  v_tbl public.event_tables%rowtype;
begin
  if v_code is null and v_token is null then
    raise exception 'יש להזין קוד או לפתוח קישור תקין';
  end if;

  if v_token is not null then
    select * into v_ev from public.events e
    where e.participant_lobby_token = v_token or e.manager_join_token = v_token
    limit 1;

    if found then
      return query select
        case when v_ev.manager_join_token = v_token then 'event_manager' else 'event_lobby' end,
        v_ev.id, v_ev.title, v_ev.status, v_ev.allow_quick_join,
        null::uuid, null::int, null::text;
      return;
    end if;

    select * into v_tbl from public.event_tables t
    where t.participant_join_token = v_token or t.facilitator_join_token = v_token
    limit 1;

    if found then
      select * into v_ev from public.events e where e.id = v_tbl.event_id;
      return query select
        case when v_tbl.facilitator_join_token = v_token then 'table_facilitator' else 'table_participant' end,
        v_ev.id, v_ev.title, v_ev.status, v_ev.allow_quick_join,
        v_tbl.id, v_tbl.table_number, v_tbl.name;
      return;
    end if;
  else
    select * into v_ev from public.events e
    where upper(e.participant_lobby_code) = upper(v_code)
       or upper(e.manager_join_code) = upper(v_code)
    limit 1;

    if found then
      return query select
        case when upper(v_ev.manager_join_code) = upper(v_code) then 'event_manager' else 'event_lobby' end,
        v_ev.id, v_ev.title, v_ev.status, v_ev.allow_quick_join,
        null::uuid, null::int, null::text;
      return;
    end if;

    select * into v_tbl from public.event_tables t
    where upper(t.participant_join_code) = upper(v_code)
       or upper(t.facilitator_join_code) = upper(v_code)
    limit 1;

    if found then
      select * into v_ev from public.events e where e.id = v_tbl.event_id;
      return query select
        case when upper(v_tbl.facilitator_join_code) = upper(v_code) then 'table_facilitator' else 'table_participant' end,
        v_ev.id, v_ev.title, v_ev.status, v_ev.allow_quick_join,
        v_tbl.id, v_tbl.table_number, v_tbl.name;
      return;
    end if;
  end if;

  raise exception 'הקוד או הקישור לא נמצאו במערכת';
end;
$$;

-- 7. הצטרפות מאוחדת לכל 4 היעדים (לובי אירוע, מנהל אירוע, משתתף שולחן, מנחה שולחן)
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

  if v_preview.event_status = 'locked' then
    if not exists (
      select 1 from public.event_participants ep
      where ep.event_id = v_preview.event_id
        and ep.user_id = v_user_id
    ) and not public.is_super_admin() and not public.is_event_manager(v_preview.event_id) then
      raise exception 'האירוע נעול ולא ניתן לצרף אליו משתתפים חדשים';
    end if;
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

-- 8. רשימת שולחנות בטוחה ללובי (ללא חשיפת קודי מנחה) ובחירת שולחן עצמאית כשמותר
create or replace function public.list_event_tables_for_lobby(p_event_id uuid)
returns table (
  table_id uuid,
  table_number int,
  name text,
  current_stage int
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'נדרשת התחברות למערכת';
  end if;

  if not (
    public.is_super_admin()
    or public.is_event_manager(p_event_id)
    or public.is_event_member(p_event_id)
  ) then
    raise exception 'אין הרשאה לצפות בשולחנות אירוע זה';
  end if;

  return query
  select et.id, et.table_number, et.name, et.current_stage
  from public.event_tables et
  where et.event_id = p_event_id
  order by et.table_number asc;
end;
$$;

create or replace function public.pick_lobby_table(p_event_id uuid, p_table_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_allow boolean;
  v_status text;
  v_next_turn int;
begin
  if v_user_id is null then
    raise exception 'נדרשת התחברות למערכת';
  end if;

  select e.allow_participant_table_switch, e.status
  into v_allow, v_status
  from public.events e
  where e.id = p_event_id;

  if not found then
    raise exception 'האירוע לא נמצא';
  end if;

  if v_status = 'locked' then
    raise exception 'האירוע נעול';
  end if;

  if not v_allow and not public.is_super_admin() and not public.is_event_manager(p_event_id) then
    raise exception 'מעבר שולחן עצמאי אינו מופעל באירוע זה. פנה למנהל האירוע לשיבוץ.';
  end if;

  if not exists (
    select 1 from public.event_tables et
    where et.id = p_table_id and et.event_id = p_event_id
  ) then
    raise exception 'השולחן לא נמצא באירוע זה';
  end if;

  select coalesce(max(ep.turn_order), 0) + 1
  into v_next_turn
  from public.event_participants ep
  where ep.table_id = p_table_id;

  update public.event_participants
  set table_id = p_table_id,
      turn_order = case when table_id = p_table_id then turn_order else v_next_turn end
  where event_id = p_event_id
    and user_id = v_user_id;

  if not found then
    insert into public.event_participants (event_id, table_id, user_id, table_role, turn_order)
    values (p_event_id, p_table_id, v_user_id, 'participant', v_next_turn);
  end if;

  return p_table_id;
end;
$$;

-- 9. שליחת הצבעה אטומית בשולחן (RPC טרנזקציוני המונע הצבעה חלקית)
create or replace function public.submit_table_ballot(
  p_table_id uuid,
  p_voter_participant_id uuid,
  p_ranked_goal_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_event_id uuid;
  v_voting_locked boolean;
  v_votes_limit int;
  v_available_goals int;
  v_required_count int;
  v_idx int;
  v_goal_id uuid;
begin
  if v_user_id is null then
    raise exception 'נדרשת התחברות למערכת';
  end if;

  select et.event_id, et.voting_locked, e.votes_per_participant
  into v_event_id, v_voting_locked, v_votes_limit
  from public.event_tables et
  join public.events e on e.id = et.event_id
  where et.id = p_table_id;

  if not found then
    raise exception 'השולחן לא נמצא';
  end if;

  if not (
    public.is_own_participant(p_voter_participant_id)
    or public.is_manual_participant_in_facilitated_table(p_voter_participant_id)
    or public.is_super_admin()
    or public.is_event_manager(v_event_id)
  ) then
    raise exception 'אין הרשאה לשלוח הצבעה עבור משתתף זה';
  end if;

  if v_voting_locked and not public.is_super_admin() and not public.is_event_manager(v_event_id) then
    raise exception 'ההצבעה בשולחן זה נעולה';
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

-- 10. עדכון get_table_private_goal_counts לכלול גם מנהל אירוע
create or replace function public.get_table_private_goal_counts(p_table_id uuid)
returns table (
  author_participant_id uuid,
  private_count bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'נדרשת התחברות למערכת';
  end if;

  if not (
    public.is_super_admin()
    or public.is_table_member(p_table_id)
    or exists (
      select 1
      from public.event_tables et
      where et.id = p_table_id
        and (public.is_event_facilitator(et.event_id) or public.is_event_manager(et.event_id))
    )
  ) then
    raise exception 'אין הרשאה לצפות בנתוני שולחן זה';
  end if;

  return query
  select
    ep.id as author_participant_id,
    count(pg.id)::bigint as private_count
  from public.event_participants ep
  left join public.personal_goals pg
    on pg.author_participant_id = ep.id
    and pg.table_id = p_table_id
    and pg.box_state = 'private'
  where ep.table_id = p_table_id
  group by ep.id;
end;
$$;

-- הרשאות הפעלה ל-RPCs החדשים
revoke all on function public.has_any_super_admin() from public;
grant execute on function public.has_any_super_admin() to anon, authenticated;

revoke all on function public.claim_initial_super_admin() from public;
grant execute on function public.claim_initial_super_admin() to authenticated;

revoke all on function public.preview_join_target(text, text) from public;
grant execute on function public.preview_join_target(text, text) to anon, authenticated;

revoke all on function public.join_with_access(text, text) from public;
grant execute on function public.join_with_access(text, text) to authenticated;

revoke all on function public.list_event_tables_for_lobby(uuid) from public;
grant execute on function public.list_event_tables_for_lobby(uuid) to authenticated;

revoke all on function public.pick_lobby_table(uuid, uuid) from public;
grant execute on function public.pick_lobby_table(uuid, uuid) to authenticated;

revoke all on function public.submit_table_ballot(uuid, uuid, uuid[]) from public;
grant execute on function public.submit_table_ballot(uuid, uuid, uuid[]) to authenticated;

-- 11. עדכון מדיניות RLS לכל 4 רמות המשתמשים (כולל שמירה על פרטיות מוחלטת ב-personal_goals)
alter table public.event_managers enable row level security;

drop policy if exists "event_managers_select" on public.event_managers;
create policy "event_managers_select"
  on public.event_managers for select
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or user_id = auth.uid()
  );

drop policy if exists "event_managers_manage_super_admin" on public.event_managers;
create policy "event_managers_manage_super_admin"
  on public.event_managers for all
  to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

drop policy if exists "profiles_select_self_admin_or_comember" on public.profiles;
create policy "profiles_select_self_admin_or_comember"
  on public.profiles for select
  to authenticated
  using (
    id = auth.uid()
    or public.is_super_admin()
    or exists (
      select 1
      from public.event_participants ep_me
      join public.event_participants ep_other
        on ep_me.event_id = ep_other.event_id
      where ep_me.user_id = auth.uid()
        and ep_other.user_id = profiles.id
    )
    or exists (
      select 1
      from public.event_participants ep
      where ep.user_id = profiles.id
        and public.is_event_manager(ep.event_id)
    )
    or exists (
      select 1
      from public.event_managers em
      where em.user_id = profiles.id
        and public.is_event_manager(em.event_id)
    )
  );

drop policy if exists "organizations_select_admin_or_member" on public.organizations;
create policy "organizations_select_admin_or_member"
  on public.organizations for select
  to authenticated
  using (
    public.is_super_admin()
    or exists (
      select 1
      from public.events e
      where e.organization_id = organizations.id
        and (public.is_event_member(e.id) or public.is_event_manager(e.id))
    )
  );

drop policy if exists "events_select_admin_or_member" on public.events;
create policy "events_select_admin_or_member"
  on public.events for select
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(id)
    or public.is_event_member(id)
  );

drop policy if exists "events_update_super_admin" on public.events;
create policy "events_update_super_admin"
  on public.events for update
  to authenticated
  using (public.is_super_admin() or public.is_event_manager(id))
  with check (public.is_super_admin() or public.is_event_manager(id));

drop policy if exists "event_tables_select_member_facilitator_or_admin" on public.event_tables;
create policy "event_tables_select_member_facilitator_or_admin"
  on public.event_tables for select
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_member(id)
    or public.is_event_facilitator(event_id)
  );

drop policy if exists "event_tables_insert_super_admin" on public.event_tables;
create policy "event_tables_insert_super_admin"
  on public.event_tables for insert
  to authenticated
  with check (public.is_super_admin() or public.is_event_manager(event_id));

drop policy if exists "event_tables_update_admin_or_table_facilitator" on public.event_tables;
create policy "event_tables_update_admin_or_table_facilitator"
  on public.event_tables for update
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_facilitator(id)
  )
  with check (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_facilitator(id)
  );

drop policy if exists "event_tables_delete_super_admin" on public.event_tables;
create policy "event_tables_delete_super_admin"
  on public.event_tables for delete
  to authenticated
  using (public.is_super_admin() or public.is_event_manager(event_id));

drop policy if exists "event_participants_select_member_facilitator_or_admin" on public.event_participants;
create policy "event_participants_select_member_facilitator_or_admin"
  on public.event_participants for select
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_event_facilitator(event_id)
    or user_id = auth.uid()
    or (table_id is not null and public.is_table_member(table_id))
  );

drop policy if exists "event_participants_insert_admin_or_manual_by_facilitator" on public.event_participants;
create policy "event_participants_insert_admin_or_manual_by_facilitator"
  on public.event_participants for insert
  to authenticated
  with check (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or (
      user_id is null
      and table_role = 'participant'
      and manual_display_name is not null
      and btrim(manual_display_name) <> ''
      and public.is_table_facilitator(table_id)
    )
  );

drop policy if exists "event_participants_update_admin_or_table_facilitator" on public.event_participants;
create policy "event_participants_update_admin_or_table_facilitator"
  on public.event_participants for update
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_facilitator(table_id)
  )
  with check (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_facilitator(table_id)
  );

drop policy if exists "event_participants_delete_admin_or_manual_by_facilitator" on public.event_participants;
create policy "event_participants_delete_admin_or_manual_by_facilitator"
  on public.event_participants for delete
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or (
      user_id is null
      and table_role = 'participant'
      and public.is_table_facilitator(table_id)
    )
  );

drop policy if exists "personal_goals_select_strict_privacy" on public.personal_goals;
create policy "personal_goals_select_strict_privacy"
  on public.personal_goals for select
  to authenticated
  using (
    (
      box_state = 'private'
      and (
        public.is_own_participant(author_participant_id)
        or public.is_manual_participant_in_facilitated_table(author_participant_id)
      )
    )
    or (
      box_state in ('proposal', 'unified')
      and (
        public.is_super_admin()
        or public.is_event_manager(event_id)
        or public.is_table_member(table_id)
        or public.is_event_facilitator(event_id)
      )
    )
  );

drop policy if exists "personal_goals_update_visible_by_facilitator_or_admin" on public.personal_goals;
create policy "personal_goals_update_visible_by_facilitator_or_admin"
  on public.personal_goals for update
  to authenticated
  using (
    box_state in ('proposal', 'unified')
    and (
      public.is_table_facilitator(table_id)
      or public.is_event_manager(event_id)
      or public.is_super_admin()
    )
  )
  with check (
    box_state in ('private', 'proposal', 'unified')
    and (
      public.is_table_facilitator(table_id)
      or public.is_event_manager(event_id)
      or public.is_super_admin()
    )
  );

drop policy if exists "group_unified_goals_select_member_facilitator_or_admin" on public.group_unified_goals;
create policy "group_unified_goals_select_member_facilitator_or_admin"
  on public.group_unified_goals for select
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_member(table_id)
    or public.is_event_facilitator(event_id)
  );

drop policy if exists "group_unified_goals_insert_admin_or_table_facilitator" on public.group_unified_goals;
create policy "group_unified_goals_insert_admin_or_table_facilitator"
  on public.group_unified_goals for insert
  to authenticated
  with check (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_facilitator(table_id)
  );

drop policy if exists "group_unified_goals_update_admin_or_event_facilitator" on public.group_unified_goals;
create policy "group_unified_goals_update_admin_or_event_facilitator"
  on public.group_unified_goals for update
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_facilitator(table_id)
    or public.is_event_facilitator(event_id)
  )
  with check (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_facilitator(table_id)
    or public.is_event_facilitator(event_id)
  );

drop policy if exists "group_unified_goals_delete_admin_or_table_facilitator" on public.group_unified_goals;
create policy "group_unified_goals_delete_admin_or_table_facilitator"
  on public.group_unified_goals for delete
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_facilitator(table_id)
  );

drop policy if exists "group_votes_select_member_facilitator_or_admin" on public.group_votes;
create policy "group_votes_select_member_facilitator_or_admin"
  on public.group_votes for select
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_table_member(table_id)
    or public.is_event_facilitator(event_id)
  );

drop policy if exists "group_votes_insert_unlocked_voter_or_admin" on public.group_votes;
create policy "group_votes_insert_unlocked_voter_or_admin"
  on public.group_votes for insert
  to authenticated
  with check (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or (
      (
        public.is_own_participant(voter_participant_id)
        or public.is_manual_participant_in_facilitated_table(voter_participant_id)
      )
      and exists (
        select 1
        from public.event_tables et
        where et.id = table_id
          and et.voting_locked = false
      )
    )
  );

drop policy if exists "group_votes_update_unlocked_voter_or_admin" on public.group_votes;
create policy "group_votes_update_unlocked_voter_or_admin"
  on public.group_votes for update
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or (
      (
        public.is_own_participant(voter_participant_id)
        or public.is_manual_participant_in_facilitated_table(voter_participant_id)
      )
      and exists (
        select 1
        from public.event_tables et
        where et.id = table_id
          and et.voting_locked = false
      )
    )
  )
  with check (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or (
      (
        public.is_own_participant(voter_participant_id)
        or public.is_manual_participant_in_facilitated_table(voter_participant_id)
      )
      and exists (
        select 1
        from public.event_tables et
        where et.id = table_id
          and et.voting_locked = false
      )
    )
  );

drop policy if exists "group_votes_delete_unlocked_voter_or_admin" on public.group_votes;
create policy "group_votes_delete_unlocked_voter_or_admin"
  on public.group_votes for delete
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or (
      (
        public.is_own_participant(voter_participant_id)
        or public.is_manual_participant_in_facilitated_table(voter_participant_id)
      )
      and exists (
        select 1
        from public.event_tables et
        where et.id = table_id
          and et.voting_locked = false
      )
    )
  );

drop policy if exists "inter_group_unified_goals_select_facilitator_or_locked_member" on public.inter_group_unified_goals;
create policy "inter_group_unified_goals_select_facilitator_or_locked_member"
  on public.inter_group_unified_goals for select
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_event_facilitator(event_id)
    or (
      public.is_event_member(event_id)
      and exists (
        select 1
        from public.events e
        where e.id = event_id
          and e.status = 'locked'
      )
    )
  );

drop policy if exists "inter_group_unified_goals_insert_facilitator_or_admin" on public.inter_group_unified_goals;
create policy "inter_group_unified_goals_insert_facilitator_or_admin"
  on public.inter_group_unified_goals for insert
  to authenticated
  with check (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_event_facilitator(event_id)
  );

drop policy if exists "inter_group_unified_goals_update_facilitator_or_admin" on public.inter_group_unified_goals;
create policy "inter_group_unified_goals_update_facilitator_or_admin"
  on public.inter_group_unified_goals for update
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_event_facilitator(event_id)
  )
  with check (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_event_facilitator(event_id)
  );

drop policy if exists "inter_group_unified_goals_delete_facilitator_or_admin" on public.inter_group_unified_goals;
create policy "inter_group_unified_goals_delete_facilitator_or_admin"
  on public.inter_group_unified_goals for delete
  to authenticated
  using (
    public.is_super_admin()
    or public.is_event_manager(event_id)
    or public.is_event_facilitator(event_id)
  );

-- 12. הוספת event_managers ל-Supabase Realtime
alter table public.event_managers replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'event_managers'
    ) then
      alter publication supabase_realtime add table public.event_managers;
    end if;
  end if;
end $$;
