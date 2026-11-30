import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = fs.readFileSync('screens/ParentCircleScreen.tsx', 'utf8');
const handler = source.match(/  function handleReport\(postId: string \| number\) \{[\s\S]*?\n  \}/)?.[0];
assert.ok(handler, 'screen report handler must exist');

function harness({ ids = ['1'], result = true, rejects = false } = {}) {
  const alerts = [];
  const calls = [];
  const warnings = [];
  let hidden = new Set();
  let actions;
  const pendingReports = { current: new Set() };
  const handleReport = vm.runInNewContext(
    handler.replace('postId: string | number', 'postId') + '\nhandleReport;',
    {
      Alert: { alert(title, _body, buttons) { alerts.push(title); if (buttons) actions = buttons; } },
      reportablePostIds: new Set(ids),
      pendingReports,
      reportPost: async (...args) => { calls.push(args); if (rejects) throw new Error('synthetic'); return result; },
      setReportedIds: update => { hidden = update(hidden); },
      console: { warn: (...args) => warnings.push(args) },
      Set,
    },
  );
  return { handleReport, alerts, calls, warnings, hidden: () => [...hidden], confirm: () => actions.find(action => action.text === 'Report').onPress() };
}

test('parent report hides confirmed server post only after accepted submission', async () => {
  const h = harness();
  h.handleReport(1);
  assert.deepEqual(h.hidden(), []);
  await h.confirm();
  assert.deepEqual(h.calls, [[1, 'parent']]);
  assert.deepEqual(h.hidden(), ['1']);
  assert.equal(h.alerts.at(-1), 'Report submitted');
});

test('false or rejected report keeps post visible and permits retry', async () => {
  for (const options of [{ result: false }, { rejects: true }]) {
    const h = harness(options);
    h.handleReport(1);
    await h.confirm();
    assert.deepEqual(h.hidden(), []);
    assert.equal(h.alerts.at(-1), 'Report not sent');
    await h.confirm();
    assert.equal(h.calls.length, 2);
    assert.deepEqual(h.warnings, options.rejects ? [
      ['SEKRET_CIRCLE_REPORT_SUBMISSION_FAILED'],
      ['SEKRET_CIRCLE_REPORT_SUBMISSION_FAILED'],
    ] : []);
  }
});

test('unconfirmed local, seed and unsafe IDs cannot submit a report', () => {
  for (const id of [1, 'seed-1', '9007199254740993']) {
    const h = harness({ ids: id === '9007199254740993' ? [id] : [] });
    h.handleReport(id);
    assert.equal(h.calls.length, 0);
    assert.equal(h.alerts.at(-1), 'Report unavailable');
  }
});

test('legacy Circle does not pretend to report or block users', () => {
  const legacy = fs.readFileSync('screens/CircleScreen.tsx', 'utf8');
  assert.doesNotMatch(legacy, /Report sent|This account has been blocked/);
  assert.match(legacy, /Reporting unavailable here/);
});
