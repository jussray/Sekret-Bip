# Parent Circle shared-backend authority

Se’kret Bip uses one canonical backend contract.

- **Canonical schema/RLS/RPC owner:** `jussray/Sekret-Bip`
- **Parent product runtime:** `jussray/Sekret-Bip-Parents`
- Specialized Bip repos may preserve/export source from Main Bip and build their own standalone experience, but they call the shared Main Bip backend contract.
- A specialized repo must not silently fork Supabase schema, RLS, auth authority, or RPC behavior into a second backend.
- Shared fixes are made in Main Bip first, proven there, then consumed/exported by the specialized app.
- Parent-only UI/navigation/product behavior stays in the parent repo.
- Production database application is always a separate mutation gate from repository merge.

## Parent Circle V2

The canonical backend surface is:

- `get_parent_community_feed(integer)`
- `create_parent_community_post(text,text)`
- `react_to_parent_community_post(uuid,text)`
- `reply_to_parent_community_post(uuid,text)`
- `report_parent_community_post(uuid,text)`

Authenticated clients do not receive raw cross-parent Parent Community rows. Restrictive RLS membranes keep `parent_community` circles, memberships, posts, comments, reactions, and V2 UUID reports behind the RPC contract while leaving other Circle kinds on their existing access model.


## SECURITY DEFINER hardening before production

Current Supabase guidance treats RLS-only `SECURITY DEFINER` helpers differently from user-facing privileged RPCs:

- internal classifiers belong outside exposed API schemas;
- user-facing privileged RPCs must pin their search path and validate caller authority;
- execute grants must be explicit.

The follow-up migration `20261026103000_harden_parent_community_security_definer_surface.sql` therefore moves the two Parent Community RLS classifiers into `private`, rewires the restrictive policies, drops the public helper endpoints, and pins the five intentionally exposed guardian RPCs to an empty search path.

## Historical PR #1189 reconciliation

The parent-only source was exported in [Parents #9](https://github.com/jussray/Sekret-Bip-Parents/pull/9), integrated in [Parents #10](https://github.com/jussray/Sekret-Bip-Parents/pull/10), and its backend ownership guarded in [Parents #11](https://github.com/jussray/Sekret-Bip-Parents/pull/11). Preserve that history without restoring the old local-cache route or duplicate parent repository adapter. Main retains the verified guardian RPC feed and the legacy detail redirect. The reconciliation removes duplicate obsolete screen props from the current feed and adds a regression assertion for one binding per prop. Production RPC availability is not established by this source change.

Branch hygiene recognizes the canonical `fix/parent-circle-v2-rpc-cutover` mission (optionally carrying its commit suffix) as the documented V2 product/API version, not a duplicate branch revision. Other versioned, backup, copy, duplicate and current-main branch names remain prohibited. The audit continues to report historical branches without deleting them.
