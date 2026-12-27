-- Source candidate: additive prerequisite for the immutable short-version
-- 20260702_control_room_ux.sql. The canonical release-health migration later
-- owns indexes, policies, function and grants; do not replay or rewrite its
-- ledger entry. Requires separate owner-reviewed out-of-order ledger plan
-- and disposable full native replay before any protected release.
begin;

create table if not exists public.control_room_releases (
  id uuid primary key default gen_random_uuid(),
  release_key text not null unique,
  commit_sha text not null,
  branch text not null default 'main',
  workflow_run_id text,
  deployed_at timestamptz not null default now(),
  baseline_started_at timestamptz,
  observation_ended_at timestamptz,
  status text not null default 'observing',
  issue_count integer not null default 0,
  error_count integer not null default 0,
  warning_count integer not null default 0,
  regression_count integer not null default 0,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Keep a newly created table closed until the canonical migration defines
-- its policy. This does not grant any role or alter existing policies.
alter table public.control_room_releases enable row level security;

commit;
