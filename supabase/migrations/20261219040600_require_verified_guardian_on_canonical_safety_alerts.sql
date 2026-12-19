begin;

-- Forward-only correction for databases that already ran reconciliation.
-- The scanner and teen-owner policy are unchanged.
alter policy "safety_alerts: linked parent read"
on public.safety_alerts
to authenticated
using (
  public.is_non_anonymous_user()
  and public.has_verified_guardian_link(user_id, auth.uid())
);

commit;
