import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const cases = [
  ['production-audience-journeys', 1],
  ['production-signup-transport', 1],
  ['production-smoke', 2],
];

for (const [spec, count] of cases) {
  test(`${spec} verifies the public range gate, not the separate /age screen`, () => {
    const publicWelcome = read('app/(onboarding)/welcome.tsx');
    const source = read(`e2e/${spec}.spec.ts`);
    assert.match(publicWelcome, /<Text style=\{\[styles\.sectionTitle, compactGate && styles\.sectionTitleCompact\]\}>Choose your age range<\/Text>/);
    assert.match(publicWelcome, /const compactGate = width < 360 \|\| height < 700;/);
    assert.doesNotMatch(source, /getByText\('How old are you\?'\)/);
    assert.equal(
      source.split("getByText('Choose your age range', { exact: true })").length - 1,
      count,
    );
    assert.equal(
      source.split("getByRole('button', { name: 'Select an age range to continue', exact: true })").length - 1,
      count,
    );
  });
}
