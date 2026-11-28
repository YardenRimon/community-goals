-- Choosing a table in the lobby moves an existing participant. Initial access
-- always goes through join_with_access and its event-specific guest rules.
create or replace function public.pick_lobby_table(p_event_id uuid, p_table_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  event_row public.events%rowtype;
  next_turn int;
begin
  if auth.uid() is null then
    raise exception 'נדרשת התחברות למערכת.';
  end if;

  select * into event_row from public.events where id = p_event_id;
  if event_row.status is distinct from 'active' then
    raise exception 'האירוע אינו פתוח לשיבוץ.';
  end if;

  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) and not event_row.allow_quick_join then
    raise exception 'נדרשת התחברות עם חשבון מזוהה לאירוע זה.';
  end if;

  if not event_row.allow_participant_table_switch
    and not (public.is_super_admin() or public.is_event_manager(p_event_id)) then
    raise exception 'מעבר שולחן עצמאי אינו מופעל באירוע זה. פנה למנהל האירוע לשיבוץ.';
  end if;

  perform 1 from public.event_tables where id = p_table_id and event_id = p_event_id for update;
  if not found then
    raise exception 'השולחן לא נמצא באירוע זה.';
  end if;

  select coalesce(max(turn_order), 0) + 1 into next_turn
  from public.event_participants where table_id = p_table_id;

  update public.event_participants
  set table_role = case when table_id = p_table_id then table_role else 'participant' end,
      turn_order = case when table_id = p_table_id then turn_order else next_turn end,
      table_id = p_table_id
  where event_id = p_event_id and user_id = auth.uid();

  if not found then
    raise exception 'יש להצטרף באמצעות קוד או קישור ההזמנה לאירוע לפני בחירת שולחן.';
  end if;
  return p_table_id;
end;
$$;
