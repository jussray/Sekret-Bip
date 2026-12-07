-- Read-only production release witness for Open Bip blocking.
-- No user rows are read or changed. Fails closed if the deployed RPCs or grants
-- do not match the repository's privacy and permanent-account contract.
do $verify$
declare
  v_feed text;
  v_block text;
begin
  if to_regprocedure('public.block_public_circle_author_from_post(bigint)') is null then
    raise exception 'open_bip_block_rpc_missing';
  end if;

  if has_function_privilege('anon', 'public.block_public_circle_author_from_post(bigint)', 'EXECUTE') then
    raise exception 'anon_can_execute_open_bip_block_rpc';
  end if;
  if not has_function_privilege('authenticated', 'public.block_public_circle_author_from_post(bigint)', 'EXECUTE') then
    raise exception 'authenticated_cannot_execute_open_bip_block_rpc';
  end if;
  if has_table_privilege('anon', 'public.blocked_users', 'SELECT')
    or has_table_privilege('anon', 'public.blocked_users', 'INSERT')
    or has_table_privilege('anon', 'public.blocked_users', 'UPDATE')
    or has_table_privilege('anon', 'public.blocked_users', 'DELETE') then
    raise exception 'anon_can_access_private_block_graph';
  end if;
  if has_table_privilege('authenticated', 'public.blocked_users', 'SELECT')
    or has_table_privilege('authenticated', 'public.blocked_users', 'INSERT')
    or has_table_privilege('authenticated', 'public.blocked_users', 'UPDATE')
    or has_table_privilege('authenticated', 'public.blocked_users', 'DELETE') then
    raise exception 'authenticated_can_access_private_block_graph';
  end if;
  if has_sequence_privilege('anon', 'public.blocked_users_id_seq', 'USAGE')
    or has_sequence_privilege('anon', 'public.blocked_users_id_seq', 'SELECT')
    or has_sequence_privilege('authenticated', 'public.blocked_users_id_seq', 'USAGE')
    or has_sequence_privilege('authenticated', 'public.blocked_users_id_seq', 'SELECT') then
    raise exception 'client_can_access_private_block_sequence';
  end if;
  if has_function_privilege('anon', 'public.get_public_circle_feed(integer)', 'EXECUTE') then
    raise exception 'anon_can_execute_open_bip_feed_rpc';
  end if;
  if not has_function_privilege('authenticated', 'public.get_public_circle_feed(integer)', 'EXECUTE') then
    raise exception 'authenticated_cannot_execute_open_bip_feed_rpc';
  end if;

  v_feed := lower(pg_get_functiondef(to_regprocedure('public.get_public_circle_feed(integer)')));
  if position('cp.public_id' in v_feed) = 0
    or position('left join public.circle_profiles cp' in v_feed) = 0
    or position('blocked_users' in v_feed) = 0
    or position('p.safety_flagged is false' in v_feed) = 0 then
    raise exception 'open_bip_feed_privacy_or_block_filter_drift';
  end if;

  v_block := lower(pg_get_functiondef(to_regprocedure('public.block_public_circle_author_from_post(bigint)')));
  if position('auth.uid()' in v_block) = 0
    or position('auth.jwt()' in v_block) = 0
    or position('p.safety_flagged is false' in v_block) = 0
    or position('blocked_users' in v_block) = 0
    or position('security definer' in v_block) = 0
    or position('search_path' in v_block) = 0 then
    raise exception 'open_bip_block_rpc_authority_or_search_path_drift';
  end if;
end
$verify$;
