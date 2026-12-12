import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const sources = ["src/utils/api.ts","src/utils/sekretReply.ts","src/features/sekret/companionEngine.ts"].map(path => readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
test("Empty Worker response preserves fallback safety and trace", () => assert.ok((s=>/if \(!data\.reply\?\.trim\(\)\) \{[\s\S]*?return \{ \.\.\.fallback, localFallbackUsed: true, safetyFlag: fallback\.safetyFlag \|\| Boolean\(data\.safetyFlag\), traceId: data\.traceId \?\? result\.meta\.traceId \};/.test(s[0]))(sources)));
test("Unavailable Worker is identified as local fallback", () => assert.ok((s=>(s[0].match(/return \{ \.\.\.fallback, localFallbackUsed: true \};/g)||[]).length===2)(sources)));
test("Pages distinguishes local and Worker fallback", () => assert.ok((s=>s[1].includes("const localFallbackUsed = guardBlocked || safetyRecovery.substituted || response.localFallbackUsed === true;")&&s[1].includes("const fallbackUsed = localFallbackUsed || response.replySource === 'fallback';")&&s[1].includes("replySource: localFallbackUsed ? 'local-fallback' : 'worker'"))(sources)));
test("Recovered safety reply is not presented as live AI", () => assert.ok((s=>s[2].includes("safetyFlag:           result.safetyFlag || safetyRecovery.substituted,")&&s[2].includes("guardBlocked || safetyRecovery.substituted ? 'fallback'"))(sources)));
