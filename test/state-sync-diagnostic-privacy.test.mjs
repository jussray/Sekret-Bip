import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const targets = [
  [
    "src/features/safety/safetyCoordinator.ts",
    1
  ],
  [
    "src/hooks/useSekretState.ts",
    1
  ],
  [
    "src/utils/api.ts",
    1
  ],
  [
    "src/utils/sekretCompanion.ts",
    2
  ],
  [
    "src/services/runtimeFingerprintLogger.ts",
    1
  ],
  [
    "src/hooks/useAppEffects.ts",
    1
  ]
];

for (const [path, count] of targets) {
  test(path + ' preserves diagnostic events without private state or provider metadata', () => {
    const source = fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    const logs = source.split('\n').filter(line => /console\.(?:warn|log)\(/.test(line));
    assert.equal(logs.length, count);
    for (const line of logs) {
      assert.match(line, /^\s*(?:if \(__DEV__\) )?console\.(?:warn|log)\('[A-Z][A-Z0-9_]{2,100}'\);\s*$/);
    }
  });
}
