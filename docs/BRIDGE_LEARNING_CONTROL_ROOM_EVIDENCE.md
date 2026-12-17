# Bridge Learning / AI Tutor — Founder Control Room evidence contract

Status: INTERNAL / NOT RELEASED

Founder Control Room may display operational evidence only:
- migration present / RLS enabled
- RPC contract checks
- teen and parent route registration
- Worker tutor route registration
- exact-head test/check state
- rollout state as disabled/internal/beta/public

It MUST NOT display:
- lesson messages or answers
- Tutor transcripts
- private Study Buddy history
- journal, mood, voice, companion, or inferred-trait data
- school identifiers or unshared uploads

Release sequence: Slice 2 authority -> Slice 3 shared UI -> Slice 4 Tutor -> privacy/red-team/E2E -> staged rollout.
