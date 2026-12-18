import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const targets = [
  [
    "src/features/activity/bipEnergy.ts",
    1
  ],
  [
    "src/features/activity/events.ts",
    2
  ],
  [
    "src/features/activity/ledger.ts",
    1
  ],
  [
    "src/features/retention/meaningfulReturn.ts",
    1
  ],
  [
    "src/services/controlRoomIssues.ts",
    2
  ],
  [
    "src/context/OnboardingContext.tsx",
    1
  ]
];

for (const [path, count] of targets) {
  test(path + ' preserves diagnostic events without provider or activity metadata', () => {
    const source = fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    const logs = source.split('\n').filter(line => line.includes('console.warn('));
    assert.equal(logs.length, count);
    for (const line of logs) {
      assert.match(line, /^\s*(?:if \((?:error && )?__DEV__\) )?console\.warn\('[A-Z][A-Z0-9_]{2,100}'\);\s*$/);
    }
  });
}
