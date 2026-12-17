begin;

-- Empty by default; only trusted service administration can enroll a pair.
create table if not exists public.bridge_learning_rollout (
  parent_link_id uuid primary key references public.parent_links(id) on delete cascade
);
alter table public.bridge_learning_rollout enable row level security;
revoke all on public.bridge_learning_rollout from public, anon, authenticated;
grant select, insert, update, delete on public.bridge_learning_rollout to service_role;

create table if not exists public.bridge_learning_sessions (
  id uuid primary key default gen_random_uuid(),
  parent_link_id uuid not null references public.parent_links(id) on delete cascade,
  teen_user_id uuid not null references auth.users(id) on delete cascade,
  parent_user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (char_length(subject) between 1 and 120),
  topic text not null check (char_length(topic) between 1 and 240),
  state text not null default 'invited' check (state in (
    'invited','working_together','teen_stumped','parent_stumped','both_stumped',
    'sekret_teaching','trying_again','teach_back','completed','needs_outside_help',
    'declined','revoked','expired'
  )),
  initiated_by text not null check (initiated_by in ('teen','parent')),
  expires_at timestamptz,
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (teen_user_id <> parent_user_id)
);

alter table public.bridge_learning_sessions enable row level security;
revoke all on table public.bridge_learning_sessions from public, anon;
grant select on table public.bridge_learning_sessions to authenticated;
grant all on table public.bridge_learning_sessions to service_role;

drop policy if exists bridge_learning_session_participant_select on public.bridge_learning_sessions;
create policy bridge_learning_session_participant_select
on public.bridge_learning_sessions for select to authenticated
using (
  public.is_non_anonymous_user()
  and auth.uid() in (teen_user_id, parent_user_id)
  and revoked_at is null
  and (expires_at is null or expires_at > now())
  and exists (
    select 1 from public.parent_links pl
    where pl.id = parent_link_id
      and pl.teen_user_id = bridge_learning_sessions.teen_user_id
      and pl.parent_user_id = bridge_learning_sessions.parent_user_id
      and pl.status = 'active'
      and pl.is_active = true
  )
);

create or replace function public.create_bridge_learning_session(
  p_parent_link_id uuid,
  p_subject text,
  p_topic text,
  p_expires_at timestamptz default null
) returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_link public.parent_links%rowtype;
  v_id uuid;
  v_role text;
begin
  if v_user_id is null or coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
    raise exception 'permanent_account_required' using errcode='42501';
  end if;
  if p_parent_link_id is null or nullif(trim(p_subject),'') is null or nullif(trim(p_topic),'') is null then
    raise exception 'invalid_learning_session' using errcode='22023';
  end if;
  select * into v_link from public.parent_links
    where id=p_parent_link_id and status='active' and is_active=true
      and (teen_user_id=v_user_id or parent_user_id=v_user_id);
  if not found or v_link.parent_user_id is null then
    raise exception 'active_parent_link_required' using errcode='42501';
  end if;
  if not exists (select 1 from public.bridge_learning_rollout where parent_link_id=v_link.id) then
    raise exception 'bridge_learning_disabled' using errcode='42501';
  end if;
  v_role := case when v_link.teen_user_id=v_user_id then 'teen' else 'parent' end;
  insert into public.bridge_learning_sessions(
    parent_link_id,teen_user_id,parent_user_id,subject,topic,initiated_by,expires_at
  ) values (
    v_link.id,v_link.teen_user_id,v_link.parent_user_id,trim(p_subject),trim(p_topic),v_role,p_expires_at
  ) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.accept_bridge_learning_session(p_session_id uuid)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_user_id uuid:=auth.uid();
begin
  if v_user_id is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
    raise exception 'permanent_account_required' using errcode='42501';
  end if;
  update public.bridge_learning_sessions s
    set state='working_together', accepted_at=now(), accepted_by=v_user_id, updated_at=now()
    where s.id=p_session_id and s.state='invited' and s.revoked_at is null
      and (s.expires_at is null or s.expires_at > now())
      and exists(select 1 from public.bridge_learning_rollout r where r.parent_link_id=s.parent_link_id)
      and v_user_id in (s.teen_user_id,s.parent_user_id)
      and ((s.initiated_by='teen' and v_user_id=s.parent_user_id) or (s.initiated_by='parent' and v_user_id=s.teen_user_id))
      and exists(select 1 from public.parent_links pl where pl.id=s.parent_link_id and pl.status='active' and pl.is_active=true
        and pl.teen_user_id=s.teen_user_id and pl.parent_user_id=s.parent_user_id);
  return found;
end;
$$;

create or replace function public.revoke_bridge_learning_session(p_session_id uuid)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare v_user_id uuid:=auth.uid();
begin
  if v_user_id is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
    raise exception 'permanent_account_required' using errcode='42501';
  end if;
  update public.bridge_learning_sessions
    set state='revoked', revoked_at=now(), updated_at=now()
    where id=p_session_id and teen_user_id=v_user_id and revoked_at is null;
  return found;
end;
$$;

revoke all on function public.create_bridge_learning_session(uuid,text,text,timestamptz) from public, anon;
grant execute on function public.create_bridge_learning_session(uuid,text,text,timestamptz) to authenticated;
revoke all on function public.accept_bridge_learning_session(uuid) from public, anon;
grant execute on function public.accept_bridge_learning_session(uuid) to authenticated;
revoke all on function public.revoke_bridge_learning_session(uuid) from public, anon;
grant execute on function public.revoke_bridge_learning_session(uuid) to authenticated;

comment on table public.bridge_learning_sessions is
  'Consent-controlled shared learning metadata only. Never stores private Study Buddy history, journals, companion chats, report cards, school identifiers, or unshared uploads.';

commit;
