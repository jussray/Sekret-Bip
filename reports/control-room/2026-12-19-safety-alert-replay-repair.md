# Bip safety-alert replay repair

Status: **local candidate**. Exact base: `8da5599b3ce22b296a312c2fecafad88eb050cf9`.
The historical [Supabase Preview run](https://github.com/jussray/Sekret-Bip/actions/runs/50432509057) failed when the legacy safety-alert policy expected a column absent on clean databases. The failing migration was byte-identical on the then-current main and #1360.

## Change

- Clean replay skips only the legacy policy statements when the canonical ownership shape is present; client table access is closed until reconciliation. Legacy policy statements are preserved, and ambiguous shapes still fail.
- A forward migration applies the existing verified-guardian relationship check to canonical parent reads. Teen ownership and server-side alert creation are unchanged.
- The hosted proof uses the canonical schema and a synthetic, rollback-contained SQL probe, including unverified linked guardians, verification downgrades, relationship revocation, unrelated users, and client write denial.

## Evidence and next gate

- Focused Node contract suites: 23 passed, zero skipped.
- Local PostgreSQL WASM fixtures: 8/8 SQL assertions per schema (canonical and legacy); probe writes rolled back. This covered the affected migrations and not the complete Supabase history or provider catalog.
- Required next proof: exact-head hosted clean Supabase replay, guardian/runtime-schema proof and the dependent test ledger. Review applicable production migration history and existing guardian impact independently before any database deployment. No changes to GitHub refs, provider configuration, production, or user data were made for this local candidate.
- Rollback before release: withdraw this candidate. After application, any correction must be a separately reviewed forward migration that preserves the guardian boundary.
- README reviewed: no change required for this unmerged, internal migration candidate.
