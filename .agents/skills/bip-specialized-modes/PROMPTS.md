# Se'kret Bip specialized prompt pack (draft)

## /superthink safety-map
"Map the proposed change across teen, guardian, operator, and service roles. Identify data classes, consent, visibility, auth/RLS, and recovery boundaries. Use only current repository evidence. Do not propose extra data collection or parent visibility by default."

## /superthink bip-journey
"Trace the canonical Se'kret Bip user journey end to end from the actual app entry through auth, service, provider/database, response, telemetry, UI, and device. Identify duplicates and bypasses before proposing a change."

## /superthink bip-redteam
"Attack the premise first. Then attack the chosen implementation for teen/parent leakage, identity confusion, unsafe moderation or wellbeing claims, RLS/auth bypass, cross-user exposure, hidden fallback, and rollback failure."

## /superspeed bip-fix
"Find one evidenced root cause in the smallest authorized scope. Preserve existing architecture. Add the narrowest regression test. Never change auth/RLS, data retention, consent, or parent visibility as a side effect."

## /superspeed bip-device-proof
"Verify the exact changed head with required tests and real browser/device proof. Capture screenshots/traces on failure. If the device or browser environment is unavailable, mark BLOCKED."

## /makeover bip-states
"Audit the selected flow for loading, empty, populated, validation, error, success, permission, consent, and recovery states. Improve clarity and accessibility without exposing private information or weakening consent."

## /makeover bip-proof
"Verify mobile and desktop layouts, keyboard/focus behavior, reduced motion where relevant, and the real user path. Separate visual evidence from auth, RLS, provider, deployment, device, and human-outcome proof."
