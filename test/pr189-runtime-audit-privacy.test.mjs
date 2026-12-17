import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../src/services/runtimeAudit.ts', import.meta.url), 'utf8');
test("raw exception text is not persisted", () => assert.ok((s=>!s.includes("error instanceof Error ? error.message : String(error)")&&s.includes("message: 'Runtime operation failed.'"))(source)));
test("logging failure does not replace the original exception", () => assert.ok((s=>/try \{\s*await captureRuntimeError\(source, error, context\);\s*\} catch \{\s*console.warn\('SEKRET_RUNTIME_AUDIT_CAPTURE_FAILED'\);\s*\}\s*throw error;/.test(s))(source)));
test("error class label is bounded", () => assert.ok((s=>s.includes("error_name: error instanceof Error ? 'Error' : 'UnknownError'"))(source)));
