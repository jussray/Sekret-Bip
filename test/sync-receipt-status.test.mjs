import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
function loadTS(path, imports = {}) {
  const source = fs.readFileSync(new URL(path, root), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module, exports: module.exports,
    require(name) {
      if (!(name in imports)) throw new Error('Unexpected fixture import: ' + name);
      return imports[name];
    },
    __DEV__: false, console: { warn() {}, error() {}, log() {} },
  }, { filename: path });
  return module.exports;
}

function trackerModule() {
  return loadTS('src/utils/syncReceipt.ts');
}

function hooksFixture() {
  const cells = [];
  let cursor = 0;
  let lastUpdate;
  const equal = (a, b) => a && b && a.length === b.length && a.every((x, index) => Object.is(x, b[index]));
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!cells[index]) cells[index] = { value: initial };
      return [cells[index].value, value => { cells[index].value = value; lastUpdate = value; }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!cells[index]) cells[index] = { current: initial };
      return cells[index];
    },
    useMemo(fn, deps) {
      const index = cursor++;
      if (!cells[index] || !equal(cells[index].deps, deps)) cells[index] = { deps, value: fn() };
      return cells[index].value;
    },
    useCallback(fn) { cursor++; return fn; },
    useLayoutEffect(fn, deps) {
      const index = cursor++;
      if (!cells[index] || !equal(cells[index].deps, deps)) {
        cells[index]?.cleanup?.();
        cells[index] = { deps, cleanup: fn() };
      }
    },
  };
  const mockImports = { react, '@/utils/supabase': { getSupabase: () => ({}) } };
  if (fs.existsSync(new URL('src/utils/syncReceipt.ts', root))) mockImports['@/utils/syncReceipt'] = trackerModule();
  const api = loadTS('hooks/useSyncStatus.ts', mockImports);
  return {
    render(subject, session) { cursor = 0; return api.useSyncStatus(subject, session); },
    status() { return typeof lastUpdate === 'string' ? lastUpdate : lastUpdate?.status; },
  };
}

test('configured clients and legacy void operations never claim cloud persistence', async () => {
  const f = hooksFixture();
  const h = f.render('synthetic-a', {});
  await h.withSyncWrap(async () => {});
  assert.equal(f.status(), 'local');
});

test('latest attempt and session epoch alone may display explicit matching acknowledgement', async () => {
  const f = hooksFixture();
  const sessionA = {};
  const h = f.render('synthetic-a', sessionA);
  let completeOld, completeLatest;
  const older = h.withSyncWrap(subject => {
    assert.equal(subject, 'synthetic-a');
    return new Promise(resolve => { completeOld = resolve; });
  });
  const latest = h.withSyncWrap(() => new Promise(resolve => { completeLatest = resolve; }));
  completeLatest({ outcome: 'failed' });
  await latest;
  assert.equal(f.status(), 'failed');
  completeOld({ outcome: 'acknowledged', subject: 'synthetic-a' });
  await older;
  assert.equal(f.status(), 'failed');

  let late;
  const previousSession = h.withSyncWrap(() => new Promise(resolve => { late = resolve; }));
  const next = f.render('synthetic-a', {}); // same subject, new authenticated session epoch
  assert.equal(next.syncStatus, 'idle');
  let staleRan = false;
  await h.withSyncWrap(async () => { staleRan = true; });
  assert.equal(staleRan, false);
  await next.withSyncWrap(async subject => ({ outcome: 'acknowledged', subject }));
  assert.equal(f.status(), 'synced');
  late({ outcome: 'failed' });
  await previousSession;
  assert.equal(f.status(), 'synced');

  const signedOut = f.render(null, null);
  assert.equal(signedOut.syncStatus, 'idle');
  await signedOut.withSyncWrap(async () => ({ outcome: 'acknowledged', subject: 'synthetic-a' }));
  assert.equal(f.status(), 'failed');
  const h2 = f.render('synthetic-b', {});
  await h2.withSyncWrap(async () => ({ outcome: 'acknowledged', subject: 'synthetic-a' }));
  assert.equal(f.status(), 'failed');
});

test('a tracker terminal acknowledgement is single-use and cannot survive release', () => {
  const tracker = trackerModule().createSyncReceiptTracker();
  const scope = Symbol('fixture');
  tracker.bind(scope, 'synthetic-a');
  const attempt = tracker.begin(scope);
  assert.equal(tracker.settle(attempt, { outcome: 'acknowledged', subject: 'synthetic-a' }), 'synced');
  assert.equal(tracker.settle(attempt, { outcome: 'failed' }), null);
  const second = tracker.begin(scope);
  tracker.release(scope);
  assert.equal(tracker.settle(second, { outcome: 'acknowledged', subject: 'synthetic-a' }), null);
  assert.equal(tracker.begin(scope), null);
});

function providerFixture() {
  const calls = [];
  let subject = 'synthetic-a';
  let configured = true;
  let response = { error: null };
  let sessionWait, upsertWait;
  let sessionChecks = 0;
  let signalSession, signalUpsert;
  const sessionStarted = new Promise(resolve => { signalSession = resolve; });
  const upsertStarted = new Promise(resolve => { signalUpsert = resolve; });
  async function lookupSubject() {
    sessionChecks += 1;
    signalSession();
    if (sessionWait) await sessionWait;
    return subject;
  }
  const client = {
    auth: { async getSession() {
      const userId = await lookupSubject();
      return { data: { session: userId ? { user: { id: userId, is_anonymous: false } } : null }, error: null };
    } },
    from(table) {
      return {
        async upsert(payload, options) {
          calls.push({ table, payload, options });
          signalUpsert();
          if (upsertWait) await upsertWait;
          if (response instanceof Error) throw response;
          return response;
        },
      };
    },
  };
  const getSupabase = () => configured ? client : null;
  const sync = loadTS('src/utils/sync.ts', {
    './supabase': { getSupabase, TABLES: { moodHistory: 'moods', parentCirclePosts: 'parent-circle', crewMembers: 'crew', roomMemory: 'room' } },
    './circleReactions': { normalizeCircleReactionCounts: value => value },
    '@/services/session': { getCurrentSessionUserId: lookupSubject },
    './storage': { loadState: async () => ({}) },
    '@/features/activity/events': { emitEvent() {}, async emitMoodEventForSubject() {} },
    './parentBridgeCompat': {}, './pointsCompat': {},
  });
  const journal = loadTS('src/features/journal/journalRepository.ts', { '@/utils/supabase': { getSupabase } });
  return {
    calls, sync, journal, sessionStarted, upsertStarted,
    get sessionChecks() { return sessionChecks; },
    delaySession(promise) { sessionWait = promise; },
    delayUpsert(promise) { upsertWait = promise; },
    setSubject(value) { subject = value; },
    setConfigured(value) { configured = value; },
    setResponse(value) { response = value; },
  };
}

test('active sync operations report an acknowledgement only after real response and exact expected subject', async () => {
  const f = providerFixture();
  const mood = { id: 1, mood: 'fixture', date: 'fixture-date', time: 'fixture-time' };
  const receipt = await f.sync.syncMoodReceipt(mood, 'synthetic-a', () => true);
  assert.equal(receipt.outcome, 'acknowledged');
  assert.equal(receipt.subject, 'synthetic-a');
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].payload[0].user_id, 'synthetic-a');
  f.setSubject('synthetic-b');
  assert.equal((await f.sync.syncMoodReceipt(mood, 'synthetic-a', () => true)).outcome, 'failed');
  assert.equal(f.calls.length, 1);
  assert.equal((await f.sync.syncMoodReceipt(mood, null, () => true)).outcome, 'local');
  assert.equal(f.calls.length, 1);
  f.setSubject(null);
  assert.equal((await f.sync.syncMoodReceipt(mood, 'synthetic-a', () => true)).outcome, 'failed');
  assert.equal(f.calls.length, 1);
  f.setSubject('synthetic-a');
  f.setResponse({ error: { message: 'synthetic-provider-error' } });
  assert.equal((await f.sync.syncMoodReceipt(mood, 'synthetic-a', () => true)).outcome, 'failed');
  f.setResponse(new Error('synthetic-offline'));
  assert.equal((await f.sync.syncParentCirclePostReceipt({ id: 2, text: 'synthetic', date: '', time: '', reactions: {} }, 'synthetic-a', () => true)).outcome, 'failed');
  assert.equal((await f.sync.syncRoomMemoryReceipt({ character: 'fixture', lastVisit: '', lastHotspot: '', lastSummon: '', visitCount: 1 }, 'synthetic-a', () => true)).outcome, 'failed');
  f.setResponse({ error: null });
  assert.equal((await f.sync.syncCrewMemberReceipt({ id: 3, name: 'fixture', emoji: '', commitment: '', cadence: 'daily' }, 'synthetic-a', () => true)).outcome, 'acknowledged');
  assert.equal(f.calls.at(-1).payload[0].user_id, 'synthetic-a');
  f.setConfigured(false);
  assert.equal((await f.sync.syncMoodReceipt(mood, 'synthetic-a', () => true)).outcome, 'local');
});

test('Teen and Parent journal acknowledgement does not write another permanent subject or claim an error as success', async () => {
  const f = providerFixture();
  const entry = { id: 4, text: 'synthetic fixture', mood: 'fixture', date: '', time: '' };
  const ack = await f.journal.upsertJournalEntry(entry, 'teen', 'synthetic-a', () => true);
  assert.equal(ack.outcome, 'acknowledged');
  assert.equal(ack.subject, 'synthetic-a');
  assert.equal(f.calls[0].payload.owner_side, 'teen');
  f.setSubject('synthetic-b');
  assert.equal((await f.journal.upsertJournalEntry(entry, 'parent', 'synthetic-a', () => true)).outcome, 'failed');
  assert.equal(f.calls.length, 1);
  assert.equal((await f.journal.upsertJournalEntry(entry, 'parent', null, () => true)).outcome, 'local');
  assert.equal(f.calls.length, 1);
  f.setSubject('synthetic-a');
  f.setResponse({ error: { message: 'synthetic-provider-error' } });
  await assert.rejects(f.journal.upsertJournalEntry(entry, 'parent', 'synthetic-a', () => true));
  assert.equal(f.calls[1].payload.owner_side, 'parent');
});

test('existing journal call fails closed before any backend write after the account subject changes', async () => {
  const f = providerFixture();
  f.setSubject('synthetic-b');
  await f.journal.upsertJournalEntry({ id: 5, text: 'synthetic old account fixture', mood: '', date: '', time: '' }, 'teen', 'synthetic-a', () => true);
  assert.equal(f.calls.length, 0);
});

function activityFixture() {
  const moodWrites = [], eventAttempts = [], eventRows = [], effects = [];
  let subject = 'synthetic-a';
  let anonymous = false;
  let switchAfterMood = false;
  let waitUser = null;
  let failure = null;
  const client = {
    auth: {
      async getUser() {
        if (waitUser) await waitUser;
        if (failure === 'auth-throw') throw new Error('synthetic auth failure');
        return { data: { user: subject ? { id: subject, is_anonymous: anonymous } : null }, error: null };
      },
    },
    from(table) {
      return {
        async upsert(payload) {
          moodWrites.push({ table, payload });
          if (switchAfterMood) subject = 'synthetic-b';
          return { error: null };
        },
        async insert(row) {
          eventAttempts.push({ table, row });
          if (failure === 'insert-throw') throw new Error('synthetic event failure');
          if (failure === 'insert-denial') return { error: { message: 'synthetic provider denial' } };
          // Existing provider authorization: only the current permanent subject
          // may persist its own row, even if the session switches during a call.
          if (!subject || anonymous || row.user_id !== subject) return { error: { message: 'synthetic RLS denial' } };
          eventRows.push(row);
          return { error: null };
        },
      };
    },
  };
  const getSupabase = () => client;
  const events = loadTS('src/features/activity/events.ts', {
    '@/utils/supabase': { getSupabase },
    '@/features/retention/meaningfulReturn': { async recordMeaningfulReturnReceipt() { effects.push('unscoped receipt'); } },
    '../../../services/sekretMemory': { async bumpStreak() { effects.push('unscoped streak'); } },
  });
  events.subscribeToEvents(() => effects.push('unscoped subscriber'));
  const sync = loadTS('src/utils/sync.ts', {
    './supabase': { getSupabase, TABLES: { moodHistory: 'moods' } },
    './circleReactions': { normalizeCircleReactionCounts: value => value },
    '@/services/session': { getCurrentSessionUserId: async () => anonymous ? null : subject },
    './storage': { loadState: async () => ({}) },
    '@/features/activity/events': events, './parentBridgeCompat': {}, './pointsCompat': {},
  });
  return {
    moodWrites, eventAttempts, eventRows, effects, sync, events,
    setSubject(value) { subject = value; },
    setAnonymous(value) { anonymous = value; },
    switchOnMoodAcknowledgement() { switchAfterMood = true; },
    setFailure(value) { failure = value; },
    delayUserCheck(promise) { waitUser = promise; },
  };
}

const moodFixture = { id: 6, mood: 'synthetic-category', date: '', time: '' };

test('mood action never creates account-B events or unscoped derived records after account switch or missing session', async () => {
  for (const subject of ['synthetic-b', null]) {
    const f = activityFixture();
    f.setSubject(subject);
    const result = await f.sync.syncMoodReceipt(moodFixture, 'synthetic-a', () => true);
    await Promise.resolve();
    assert.equal(result.outcome, 'failed');
    assert.equal(f.moodWrites.length, 0);
    assert.equal(f.eventAttempts.length, 0);
    assert.equal(f.eventRows.length, 0);
    assert.deepEqual(f.effects, []);
  }
  const unauthenticated = activityFixture();
  assert.equal((await unauthenticated.sync.syncMoodReceipt(moodFixture, null, () => true)).outcome, 'local');
  await Promise.resolve();
  assert.equal(unauthenticated.moodWrites.length, 0);
  assert.equal(unauthenticated.eventAttempts.length, 0);
  assert.deepEqual(unauthenticated.effects, []);
});

test('confirmed mood write sends its existing server event only to the same permanent subject; no unscoped local derived write', async () => {
  const f = activityFixture();
  assert.equal((await f.sync.syncMoodReceipt(moodFixture, 'synthetic-a', () => true)).outcome, 'acknowledged');
  assert.equal(f.moodWrites.length, 1);
  assert.equal(f.eventRows.length, 1);
  assert.equal(f.eventRows[0].user_id, 'synthetic-a');
  assert.equal(f.eventRows[0].event_type, 'mood_logged');
  assert.equal(f.eventRows[0].meta.mood, 'synthetic-category');
  assert.deepEqual(f.effects, []);
});

test('late account change after mood acknowledgement or during event validation stops the event side effect', async () => {
  const switched = activityFixture();
  switched.switchOnMoodAcknowledgement();
  assert.equal((await switched.sync.syncMoodReceipt(moodFixture, 'synthetic-a', () => true)).outcome, 'acknowledged');
  assert.equal(switched.moodWrites.length, 1);
  assert.equal(switched.eventAttempts.length, 0);
  assert.deepEqual(switched.effects, []);

  const late = activityFixture();
  let resolveUser;
  late.delayUserCheck(new Promise(resolve => { resolveUser = resolve; }));
  const pending = late.sync.syncMoodReceipt(moodFixture, 'synthetic-a', () => true);
  // Yield only to synthetic promise resolution; no user or provider traffic.
  for (let i = 0; i < 8 && late.moodWrites.length === 0; i++) await Promise.resolve();
  assert.equal(late.moodWrites.length, 1);
  late.setSubject('synthetic-b');
  resolveUser();
  await pending;
  assert.equal(late.eventAttempts.length, 0);
  assert.deepEqual(late.effects, []);
});

test('unbound legacy mood calls, anonymous accounts and direct unscoped mood emission fail closed', async () => {
  const f = activityFixture();
  f.sync.syncMood(moodFixture);
  f.events.emitEvent('mood_logged', { mood: 'synthetic-category' });
  await Promise.resolve(); await Promise.resolve();
  assert.equal(f.moodWrites.length, 0);
  assert.equal(f.eventAttempts.length, 0);
  assert.deepEqual(f.effects, []);
  const anonymous = activityFixture();
  anonymous.setAnonymous(true);
  assert.equal((await anonymous.sync.syncMoodReceipt(moodFixture, 'synthetic-a', () => true)).outcome, 'failed');
  await Promise.resolve();
  assert.equal(anonymous.moodWrites.length, 0);
  assert.equal(anonymous.eventAttempts.length, 0);
  assert.deepEqual(anonymous.effects, []);
});

test('same-subject new session invalidates a pending primary or derived mood operation', async () => {
  const f = activityFixture();
  let current = true;
  const pendingPrimary = f.sync.syncMoodReceipt(moodFixture, 'synthetic-a', () => current);
  current = false;
  assert.equal((await pendingPrimary).outcome, 'failed');
  assert.equal(f.moodWrites.length, 0);
  assert.equal(f.eventAttempts.length, 0);

  const late = activityFixture();
  let scopeCurrent = true;
  let resolveUser;
  late.delayUserCheck(new Promise(resolve => { resolveUser = resolve; }));
  const pendingEvent = late.sync.syncMoodReceipt(moodFixture, 'synthetic-a', () => scopeCurrent);
  for (let i = 0; i < 8 && late.moodWrites.length === 0; i++) await Promise.resolve();
  assert.equal(late.moodWrites.length, 1);
  scopeCurrent = false; // account reauthenticated with same subject, new epoch
  resolveUser();
  assert.equal((await pendingEvent).outcome, 'acknowledged'); // primary only
  assert.equal(late.eventAttempts.length, 0);
  assert.deepEqual(late.effects, []);
});

test('latest attempt status cannot invalidate a legitimate earlier same-session event, but release does', () => {
  const tracker = trackerModule().createSyncReceiptTracker();
  const scope = Symbol();
  tracker.bind(scope, 'synthetic-a');
  const a = tracker.begin(scope);
  tracker.begin(scope);
  assert.equal(tracker.isSessionCurrent(a), true);
  assert.equal(tracker.settle(a, { outcome: 'acknowledged', subject: 'synthetic-a' }), null);
  tracker.release(scope);
  assert.equal(tracker.isSessionCurrent(a), false);
});

const receiptOperations = [
  ['Teen journal', (f, subject, current) => f.journal.upsertJournalEntry({ id: 31, text: 'synthetic', mood: '', date: '', time: '' }, 'teen', subject, current)],
  ['Parent journal', (f, subject, current) => f.journal.upsertJournalEntry({ id: 32, text: 'synthetic', mood: '', date: '', time: '' }, 'parent', subject, current)],
  ['parent Circle', (f, subject, current) => f.sync.syncParentCirclePostReceipt({ id: 33, text: 'synthetic', date: '', time: '', reactions: {} }, subject, current)],
  ['room memory', (f, subject, current) => f.sync.syncRoomMemoryReceipt({ character: 'fixture', lastVisit: '', lastHotspot: '', lastSummon: '', visitCount: 1 }, subject, current)],
  ['crew member', (f, subject, current) => f.sync.syncCrewMemberReceipt({ id: 34, name: 'synthetic', emoji: '', commitment: '', cadence: 'daily' }, subject, current)],
];

for (const [name, operation] of receiptOperations) {
  test(name + ' rejects expired same-subject epoch after delayed preflight with no provider write', async () => {
    const f = providerFixture();
    const tracker = trackerModule().createSyncReceiptTracker();
    const old = Symbol(), fresh = Symbol();
    tracker.bind(old, 'synthetic-a');
    const attempt = tracker.begin(old);
    let releaseLookup;
    f.delaySession(new Promise(resolve => { releaseLookup = resolve; }));
    const pending = operation(f, attempt.subject, () => tracker.isSessionCurrent(attempt));
    await f.sessionStarted;
    tracker.release(old);
    tracker.bind(fresh, 'synthetic-a');
    releaseLookup();
    assert.equal((await pending).outcome, 'failed');
    assert.equal(f.calls.length, 0);
  });

  test(name + ' rejects changed/missing provider subject, missing callback, and signed-out local no-op', async () => {
    for (const user of ['synthetic-b', null]) {
      const f = providerFixture();
      let releaseLookup;
      f.delaySession(new Promise(resolve => { releaseLookup = resolve; }));
      const pending = operation(f, 'synthetic-a', () => true);
      await f.sessionStarted;
      f.setSubject(user);
      releaseLookup();
      assert.equal((await pending).outcome, 'failed');
      assert.equal(f.calls.length, 0);
    }
    const missing = providerFixture();
    assert.equal((await operation(missing, 'synthetic-a', undefined)).outcome, 'failed');
    assert.equal(missing.calls.length, 0);
    assert.equal(missing.sessionChecks, 0);
    for (const value of [undefined, '']) {
      const invalid = providerFixture();
      assert.equal((await operation(invalid, value, () => true)).outcome, 'failed');
      assert.equal(invalid.calls.length, 0);
      assert.equal(invalid.sessionChecks, 0);
    }
    const signedOut = providerFixture();
    assert.equal((await operation(signedOut, null, () => true)).outcome, 'local');
    assert.equal(signedOut.calls.length, 0);
    assert.equal(signedOut.sessionChecks, 0);
    const stale = providerFixture();
    assert.equal((await operation(stale, 'synthetic-a', () => false)).outcome, 'failed');
    assert.equal(stale.calls.length, 0);
    assert.equal(stale.sessionChecks, 0);
  });

  test(name + ' checks the epoch at the final mutation boundary', async () => {
    const f = providerFixture();
    let checks = 0;
    const finalCheck = name.includes('journal') ? 3 : 4;
    const result = await operation(f, 'synthetic-a', () => ++checks < finalCheck);
    assert.equal(result.outcome, 'failed');
    assert.equal(checks, finalCheck);
    assert.equal(f.calls.length, 0);
  });

  test(name + ' late accepted provider completion remains old operation evidence, not current-session success', async () => {
    const f = providerFixture();
    const tracker = trackerModule().createSyncReceiptTracker();
    const old = Symbol(), fresh = Symbol();
    tracker.bind(old, 'synthetic-a');
    const attempt = tracker.begin(old);
    let resolveResponse;
    f.delayUpsert(new Promise(resolve => { resolveResponse = resolve; }));
    const pending = operation(f, attempt.subject, () => tracker.isSessionCurrent(attempt));
    await f.upsertStarted; // actual mutation already submitted, cannot be recalled
    assert.equal(f.calls.length, 1);
    tracker.release(old);
    tracker.bind(fresh, 'synthetic-b');
    f.setSubject('synthetic-b');
    resolveResponse();
    const receipt = await pending;
    assert.equal(receipt.outcome, 'acknowledged');
    assert.equal(receipt.subject, 'synthetic-a');
    assert.equal(tracker.settle(attempt, receipt), null);
    assert.equal(f.calls.length, 1); // no retry or replay
  });
}


test('throwing cloud work settles only the current attempt as failed, never a stale session', async () => {
  const f = hooksFixture();
  const h = f.render('synthetic-a', {});
  await h.withSyncWrap(async () => { throw new Error('synthetic cloud failure'); });
  assert.equal(f.status(), 'failed');
  let rejectOld;
  const old = h.withSyncWrap(() => new Promise((resolve, reject) => { rejectOld = reject; }));
  const next = f.render('synthetic-b', {});
  await next.withSyncWrap(async subject => ({ outcome: 'acknowledged', subject }));
  rejectOld(new Error('synthetic stale failure'));
  await old;
  assert.equal(f.status(), 'synced');
});

test('derived mood event reports provider refusal and throws truthfully, without falsifying primary acknowledgement', async () => {
  for (const failure of ['auth-throw', 'insert-throw', 'insert-denial']) {
    const f = activityFixture();
    f.setFailure(failure);
    assert.equal(await f.events.emitMoodEventForSubject('synthetic-a', 'synthetic-category', () => true), false);
    assert.equal(f.eventRows.length, 0);
    assert.deepEqual(f.effects, []);
    assert.equal((await f.sync.syncMoodReceipt(moodFixture, 'synthetic-a', () => true)).outcome, 'acknowledged');
    assert.equal(f.moodWrites.length, 1);
    assert.equal(f.eventRows.length, 0);
    assert.deepEqual(f.effects, []);
  }
  const f = activityFixture();
  assert.equal(await f.events.emitMoodEventForSubject('synthetic-a', 'synthetic-category', () => true), true);
  assert.equal(f.eventRows.length, 1);
  assert.equal(await f.events.emitMoodEventForSubject('synthetic-b', 'synthetic-category', () => true), false);
  assert.equal(await f.events.emitMoodEventForSubject('synthetic-a', 'synthetic-category', () => false), false);
  assert.equal(f.eventRows.length, 1);
});
