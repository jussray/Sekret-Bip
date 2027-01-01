# AGENT_LOG.md
# Se'kret Bip — Append-Only Agent Feedback Log
#
# PURPOSE
# Agents write to this file after every significant action.
# Future agents read this file before acting.
# This closes the OODA loop by giving agents memory of past decisions.
#
# RULES
# - Append only. Never delete or edit past entries.
# - No secrets, tokens, keys, or private user data. Ever.
# - No file paths to private content or internal URLs.
# - One entry per meaningful action or correction.
# - Be specific about what was wrong — vague entries have no value.
#
# FORMAT
# ---
# DATE: YYYY-MM-DD
# AGENT: [agent name or "human"]
# TRACK: [Control Room OS | Bip Room UI | Shared]
# ACTION: [one sentence — what was done]
# WHY: [one sentence — why this was the right move]
# WRONG: [one sentence — what assumption was incorrect, or "none"]
# PRESERVED: [what existing work was kept intact]
# REMAINS: [what is still unfinished, if anything]
# ---

---
DATE: 2026-07-07
AGENT: Perplexity (external AI assistant)
TRACK: Control Room OS
ACTION: Created AGENT_LOG.md at repo root as an append-only agent feedback file.
WHY: The OODA loop in AGENTS.md had no feedback mechanism — agents acted but had no way to record corrections for future agents. This file closes that loop.
WRONG: In prior session, "Control Room OS" and "Bip Room UI" were conflated into a single mental bucket called "control room." These are two distinct tracks and must never be merged.
PRESERVED: All existing files untouched. This is a purely additive change.
REMAINS: Item 2 (Supabase → Worker → AI reply contract test) and Item 3 (Raylene room hotspot extraction) are queued but not yet started.
---

---
## TRACK DEFINITIONS (locked — do not change without human approval)

### Control Room OS
The founder operating system that builds and operates Bip.
Scope: missions, workers, connectors, local agent behavior, fallback logic, OODA loop infrastructure.
Location: repo root, .agents/, worker/, AGENTS.md, CLAUDE.md, this file.

### Bip Room UI
The in-app teen room experience inside the Bip product.
Scope: room backgrounds, hotspots, stickers, characters, room serialization, RoomScreen.tsx.
Location: assets/, screens/RoomScreen.tsx, ROOM_ASSET_MAP.md.

### Rule
One is the workshop. One is the product.
An agent working on Control Room OS does not touch Bip Room UI files, and vice versa, unless the task explicitly crosses tracks and a human has confirmed the crossing.
---

---
DATE: 2026-07-07
AGENT: GPT-5.5
TRACK: Control Room OS
ACTION: Added a Supabase to Cloudflare Worker AI reply contract test with explicit skip behavior and a named npm script.
WHY: This is the smallest test-only guard for the Supabase write/read seam, Worker request boundary, and reply-shaped response without touching product UI or production behavior.
WRONG: none
PRESERVED: Existing Worker, Supabase schema, app routes, assets, screens, and Room UI files were left unchanged; paid AI remains opt-in through test env configuration.
REMAINS: The live contract path still requires Control Room operators to provide safe environment variables and choose fallback, fixture, or paid Worker mode before it will run.
---


---
DATE: 2026-12-30
AGENT: GPT-6
TRACK: Control Room OS
ACTION: Re-ran the exact-head "Publish exact-head test ledger" job for PR #1382 after the initial observation window had ended; recorded the repeat failure without changing product or migration source.
WHY: The first ledger snapshot contained one running workflow-startup observation, so a retry was needed to distinguish a transient pending state from a stable failure.
WRONG: The retry did not clear the failure; the exact-head artifact identifies a failed "Workflow startup: PR Continuity (pull_request_target)" observation and one still-running Control Room Test Ledger CI startup observation. The ledger remains failed, not green.
PRESERVED: Existing PR source, UI, Supabase migrations, migration history, provider configuration, and all prior evidence remain unchanged. No credentials, secrets, live database, route, or payment operation was accessed.
REMAINS: Diagnose the PR Continuity startup failure and observer self-observation; rerun local Supabase reset only in a working checkout. Migration filename inspection found no duplicate numeric prefixes, and hosted migration replay/version-integrity checks passed on this exact head. Local reset was not run because this environment cannot resolve github.com to obtain a checkout.
ROLLBACK: Revert only this append-only log commit on the PR branch if necessary; preserve the earlier log and all branch history.
---


## 2026-12-31
- Change: add opt-in local healthy-habit suggestion to existing Calm screen, with one routine anchor, place and shorter busy-day version.
- Why: private general wellbeing support without new providers, tracking, raw health data or remote persistence.
- Evidence: local engine test RED (missing module), then GREEN 4/4, including 27 supported enum combinations. Full app CI and runtime verification remain pending; no deployment claimed.
- Rollback: revert this isolated commit after review; no migration or provider changes.
- Founder feedback + reason: audit-first reversible source implementation authorized; production promotion is not authorized.
- Approvals needed: exact-head founder release approval after required checks and runtime proof.

## 2027-01-01
- Change: share the existing no-network receipt-test environment helper between failure and live-body-success tests; retain both fixture run identities and all authorization assertions.
- Why: exact DevSkim alert #904 (DS440010) falsely identifies a duplicated receipt-environment name as an OpenSSL constant. The shared fixture removes duplication without touching TLS, application source, scanner, exclusions or gates.
- Evidence: original native head 1f0849fb4d36883d2d53d1e180615928e3a345a7; native check 164363421632; existing local suite 9/9 and candidate local suite 9/9; exact pinned rule regex finds two environment literals before and one pre-existing unchanged literal after; signed source commit af19e32678d7b4de888e33e68b8f3b6afaaf7687; no hosted scanner or runtime claim.
- Rollback: authorized protected revert of isolated test/log commits; preserve prior branch history.
- Founder feedback + reason: smallest reversible repair, preserve evidence behavior and fail-closed release.
- Approvals needed: exact successor native CI and independent release authority; no merge or release executed.
