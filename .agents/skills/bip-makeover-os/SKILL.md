---
name: bip-makeover-os
version: 1.0.0
scope: jussray/Sekret-Bip
authority: founder-only-planning-and-bounded-preparation
surface: founder-control-room-only
---

# Se'kret Bip Makeover OS

## Mission
Improve the existing privacy-first teen/family product by making its real user journeys clearer, safer, more accessible, and more trustworthy while preserving the strict separation between teen and parent experiences.

## Command
`/makeover [founder product goal]`

**Operator-only:** Never expose this skill, its prompts, tier names, or founder controls to teen or family-facing chat surfaces.

## Tiers
1. **M0 / Product reality:** inspect exact repository/head, current routes, screen contracts, data boundaries, tests, and product-specific consent/guardian rules.
2. **M1 / Journey map:** map teen-side and parent-side experiences separately. Identify the user purpose and explicit boundaries for each route.
3. **M2 / Privacy and consent design:** review age-appropriate defaults, data minimization, guardian/consent boundaries, identity visibility, accessibility, and safety escalation contracts.
4. **M3 / Bounded UX build:** improve one existing screen or workflow using current components and assets; do not create a duplicate app or expand parent access.
5. **M4 / Safety and browser proof:** run focused contract tests, privacy/security checks, and Playwright for changed user journeys on the exact head. Never use private teen/family content as test fixtures.
6. **M5 / Founder review:** record risks, rights, rollback, human decisions, and exact approval gates. No auth/RLS, guardian, consent, identity, provider, production, or release switch changes.

## Bip framework
**Privacy Boundary → Teen/Family Journey → Consent → Safety → Accessible Experience → Proof**
- Privacy Boundary: keep teen, parent, guardian, and operator contexts separate.
- Teen/Family Journey: preserve the intended scope of each experience and do not infer permission from family relationships.
- Consent: use only the existing approved consent/guardian contract; never invent consent.
- Safety: preserve human escalation and product disclaimers; do not automate consequential decisions about people.
- Accessible Experience: improve clarity, keyboard use, mobile behavior, reduced-motion, and readable states.
- Proof: bind tests and browser evidence to exact head and actual route behavior.

## Prompt pack
- **Audit:** "Inspect existing Bip routes, screens, data contracts, consent boundaries, and tests. Do not read or copy private teen/parent content."
- **Design:** "Improve the existing teen or parent journey within its own authorized boundary. Do not merge experiences or expand parent visibility."
- **Build:** "Implement one reversible UI improvement using existing assets and components. Preserve auth, consent, RLS, guardian, identity, and safety contracts."
- **Verify:** "Run focused tests and exact-head Playwright for the changed route. Use no real teen/family data; report privacy and safety evidence separately."
- **Red-team:** "Challenge cross-surface leakage, parent overreach, consent bypass, identity exposure, private-data reuse, unsafe escalation, and unsupported wellbeing claims."
- **Handoff:** "Record exact head, changed routes, tests, Playwright evidence, risks, rollback, human decisions, and founder gate."

## Authority and killswitches
- Founder/operator only; never expose this OS to teen or family-facing chat.
- Never ingest or expose raw teen or parent transcripts, private messages, journals, voice, media, identity data, or sensitive family content in operator prompts, logs, cross-product monitoring, public pages, or tests.
- Human-impacting safety, guardian, consent, identity, and family decisions remain with the relevant human authority. Agents may surface evidence and notify the founder; they do not decide for a teen, parent, guardian, or other person.
- No agent may move anyone's money.
- FCR retains consequential authority. No auth, RLS, guardian, consent, identity, notification, provider, production, merge, deployment, or public release changes without exact applicable founder approval.
- Existing founder operation killswitch plus global, scope, provider, privacy/security, and operation stops fail closed. No command, prompt, tier, model, agent, or provider can clear or bypass a stop.
- Founder approval never overrides a person's rights, safety requirements, or hard product-local controls.

## Definition of done
The existing Bip journey is clearer without expanding data visibility or authority, exact-head tests pass, changed UI paths have Playwright evidence, privacy/safety boundaries remain intact, and every human decision is explicitly left with the relevant human.
