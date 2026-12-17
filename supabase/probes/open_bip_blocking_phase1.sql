-- Open Bip block and pseudonymous identity integration probe.
-- Runs only against the ephemeral local Supabase database in PR CI.
-- Synthetic users/posts only. All writes are rolled back.
begin;

create temp table open_bip_block_context (
  label text primary key,
  user_id uuid not null,
  public_id uuid,
  post_id bigint,
  safe_post_id bigint
) on commit drop;

insert into open_bip_block_context(label, user_id)
values
  ('user_a', gen_random_uuid()),
  ('user_b', gen_random_uuid()),
  ('user_c', gen_random_uuid()),
  ('user_d', gen_random_uuid());

insert into auth.users(id, is_anonymous, created_at, updated_at)
select user_id, false, now(), now()
from open_bip_block_context;

insert into public.circle_profiles(user_id, nickname, avatar_emoji, account_type)
select user_id, 'Synthetic ' || label, '🌙', 'teen'
from open_bip_block_context;

-- Keep this probe entirely local even if a developer's local Vault has a scan secret.
alter table public.public_circle_posts disable trigger safety_scan_public_circle;

update open_bip_block_context context
set public_id = profile.public_id
from public.circle_profiles profile
where profile.user_id = context.user_id;

with inserted as (
  insert into public.public_circle_posts(user_id, text, safety_flagged)
  select user_id, 'Synthetic Open Bip block probe post ' || label, label = 'user_d'
  from open_bip_block_context
  returning id, user_id
)
update open_bip_block_context context
set post_id = inserted.id
from inserted
where inserted.user_id = context.user_id;

with inserted as (
  insert into public.public_circle_posts(user_id, text, safety_flagged)
  select user_id, 'Synthetic safe Open Bip post user_d', false
  from open_bip_block_context
  where label = 'user_d'
  returning id, user_id
)
update open_bip_block_context context
set safe_post_id = inserted.id
from inserted
where inserted.user_id = context.user_id;

grant select on open_bip_block_context to authenticated;
set local role authenticated;

do $probe$
declare
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_d uuid;
  v_a_post bigint;
  v_b_post bigint;
  v_c_post bigint;
  v_d_post bigint;
  v_d_safe_post bigint;
  v_c_public_id uuid;
  v_returned_author uuid;
begin
  select user_id, post_id into v_a, v_a_post
  from open_bip_block_context where label = 'user_a';
  select user_id, post_id into v_b, v_b_post
  from open_bip_block_context where label = 'user_b';
  select user_id, post_id, public_id into v_c, v_c_post, v_c_public_id
  from open_bip_block_context where label = 'user_c';
  select user_id, post_id, safe_post_id into v_d, v_d_post, v_d_safe_post
  from open_bip_block_context where label = 'user_d';

  if has_function_privilege('anon', 'public.block_public_circle_author_from_post(bigint)', 'EXECUTE') then
    raise exception 'anon_role_can_execute_block_rpc';
  end if;
  if not has_function_privilege('authenticated', 'public.block_public_circle_author_from_post(bigint)', 'EXECUTE') then
    raise exception 'authenticated_role_cannot_execute_block_rpc';
  end if;
  if has_function_privilege('anon', 'public.get_public_circle_feed(integer)', 'EXECUTE') then
    raise exception 'anon_role_can_execute_feed_rpc';
  end if;
  if not has_function_privilege('authenticated', 'public.get_public_circle_feed(integer)', 'EXECUTE') then
    raise exception 'authenticated_role_cannot_execute_feed_rpc';
  end if;

  perform set_config('request.jwt.claim.sub', v_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', v_a, 'role', 'authenticated', 'is_anonymous', false
  )::text, true);

  if public.block_public_circle_author_from_post(v_b_post) is distinct from true then
    raise exception 'block_rpc_did_not_confirm';
  end if;
  if exists (
    select 1 from public.get_public_circle_feed(100)
    where post_id = v_b_post
  ) then
    raise exception 'blocked_author_still_visible_to_blocker';
  end if;
  if not exists (
    select 1 from public.get_public_circle_feed(100)
    where post_id = v_a_post
  ) then
    raise exception 'blocker_cannot_see_own_post';
  end if;

  -- Repeating the same block is safe and idempotent.
  if public.block_public_circle_author_from_post(v_b_post) is distinct from true then
    raise exception 'repeated_block_not_idempotent';
  end if;

  -- Self-blocking must fail closed.
  begin
    perform public.block_public_circle_author_from_post(v_a_post);
    raise exception 'self_block_was_accepted';
  exception
    when sqlstate '22023' then null;
  end;

  -- A safety-flagged post is not a valid surface for blocking its author.
  begin
    perform public.block_public_circle_author_from_post(v_d_post);
    raise exception 'flagged_post_was_accepted';
  exception
    when no_data_found then null;
  end;
  if not exists (
    select 1 from public.get_public_circle_feed(100)
    where post_id = v_d_safe_post
  ) then
    raise exception 'flagged_post_created_block_relationship';
  end if;

  -- A block is reciprocal for feed visibility.
  perform set_config('request.jwt.claim.sub', v_b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', v_b, 'role', 'authenticated', 'is_anonymous', false
  )::text, true);
  if exists (
    select 1 from public.get_public_circle_feed(100)
    where post_id = v_a_post
  ) then
    raise exception 'block_relationship_not_reciprocal';
  end if;

  -- The feed's compatibility field must expose the random public id, never auth.users.id.
  perform set_config('request.jwt.claim.sub', v_c::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', v_c, 'role', 'authenticated', 'is_anonymous', false
  )::text, true);
  select author_user_id into v_returned_author
  from public.get_public_circle_feed(100)
  where post_id = v_c_post;
  if v_returned_author is distinct from v_c_public_id then
    raise exception 'feed_did_not_return_public_circle_id';
  end if;
  if v_returned_author = v_c then
    raise exception 'feed_exposed_private_auth_user_id';
  end if;

  -- Anonymous Auth identities cannot block permanent-account content.
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', v_c, 'role', 'authenticated', 'is_anonymous', true
  )::text, true);
  begin
    perform public.block_public_circle_author_from_post(v_a_post);
    raise exception 'anonymous_account_block_was_accepted';
  exception
    when insufficient_privilege then null;
  end;
end
$probe$;

reset role;
alter table public.public_circle_posts enable trigger safety_scan_public_circle;
rollback;
