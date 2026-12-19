-- Legacy replay guard for the parent-safe activity snapshot.
-- The canonical timestamped migration 20260626052642 creates both the table
-- and this view. This legacy 8-digit version is already recorded remotely;
-- on a clean replay it runs before the canonical table exists, so defer the
-- view creation to the canonical migration instead of failing the reset.
do $$
begin
  if to_regclass('public.teen_activity_summary') is not null then
    execute $sql$
      create or replace view public.parent_teen_activity_snapshot as
      select
        tas.user_id,
        tas.streak_days,
        tas.session_count,
        tas.points_tier
      from public.teen_activity_summary tas
    $sql$;

    execute 'grant select on public.parent_teen_activity_snapshot to authenticated';
    execute $sql$
      comment on view public.parent_teen_activity_snapshot is
      'Parent-readable snapshot of teen activity. Intentionally omits last_active_at and updated_at.'
    $sql$;
  else
    raise notice 'Parent activity snapshot deferred to canonical migration 20260626052642';
  end if;
end
$$;
