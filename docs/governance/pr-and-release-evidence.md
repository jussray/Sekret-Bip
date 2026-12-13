# PR checks and production release evidence

The `deploy` check runs on every pull request targeting `main`. It runs
the exact candidate's source-only Cloudflare Access, app binding, branch,
deployment impact, and smoke contracts, then proves its Worker dry run and
Pages build. It does not use Production secrets or an environment deployment.

A green source contract cannot satisfy a live-provider job or a required
deployment. These are separate subjects:

| Evidence | Where it belongs |
| --- | --- |
| Exact candidate, source contracts, dry-run deployability | Required PR `deploy` check |
| Approved preview or login witness | The applicable real protected environment and exact candidate |
| Provider Access and production branch authority | Protected trusted-main provider audit |
| Exact merged deployment and production runtime smoke | Protected main release and post-deploy smoke |

## Reviewing a live ruleset correction

1. Read every effective rule for `main`; use the rule source, ID, check
   name and app identity, not just the display name. Export the existing
   rules for rollback. Check active overlapping rulesets.
2. Prove the PR `deploy` result on the exact current candidate and verify
   the retained trusted-main audits on their own applicable subject.
   Missing, skipped, stale, wrong-app, and incomplete results do not pass.
3. If a native merge prerequisite only runs after merge, map it to a
   protected release requirement before proposing a ruleset change. Keep
   publish/mutation authority blocked on an absent or failed live witness.
   Do not create fake GitHub deployment statuses or move Production
   credentials or deployment jobs onto a pull request. Resolve unmapped
   external checks and deployment environments with their owners; leave
   them enforced until their replacement has been proved, where applicable.
4. Keep Code Owners, independent last-push approval, exact-head founder
   approval, and security protections. Do not add a bypass actor or weaken
   review or scanner requirements. Only the founder-approved exact rule
   diff may be applied. Read the changed rule and a real PR back after any
   approved change; roll back to the exported rule if enforcement differs.

This change is source-side preparation. It does not change native GitHub
rules, certify any historical PR, approve any merge, or prove production.
