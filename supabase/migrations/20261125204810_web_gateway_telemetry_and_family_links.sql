-- Migration: 20261125204810_web_gateway_telemetry_and_family_links.sql
-- Description: Adds analytics_events table and web gateway parent linking surface

begin;

-- 1. Analytics Events (funnel tracking for signup_attempted, teen_age_selected)
create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  event_name text not null,
  payload jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

-- RLS: clients can insert only unlinked, closed-schema funnel events.
-- Raw events are available only to the server-side service role.
alter table public.analytics_events enable row level security;

create policy "Allow bounded unlinked funnel event insertion"
  on public.analytics_events
  for insert
  to anon, authenticated
  with check (
    user_id is null
    and (
      (event_name = 'signup_attempted' and payload in (
        '{"side":"teen","age_band":null}'::jsonb,
        '{"side":"parent","age_band":null}'::jsonb
      ))
      or
      (event_name = 'teen_age_selected' and payload in (
        '{"age_band":"under-13"}'::jsonb,
        '{"age_band":"13-15"}'::jsonb,
        '{"age_band":"16-17"}'::jsonb,
        '{"age_band":"18-19"}'::jsonb,
        '{"age_band":"parent"}'::jsonb
      ))
    )
  );

revoke all on public.analytics_events from public, anon, authenticated;
grant insert (event_name, payload) on public.analytics_events to anon, authenticated;
grant select on public.analytics_events to service_role;

-- 2. Index for monthly onboarding performance queries
create index if not exists idx_analytics_events_name_created
  on public.analytics_events (event_name, created_at desc);

commit;
