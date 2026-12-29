import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

// Run real source in an isolated synthetic module fixture; no account,
// provider, storage, or private device records are accessed.
const load = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const compile = (source, names, globals) => {
  const code = stripTypeScriptTypes(source.replace(/^import .*;\s*$/gm, '').replace(/^export /gm, ''));
  return new Function(...Object.keys(globals), code + '\nreturn {' + names.join(',') + '};')(...Object.values(globals));
};
const sessionSource = load('../src/services/session.ts');
const storageSource = load('../src/utils/storage.ts');

function fixture(failure) {
  const calls = [];
  const errorCodes = [];
  const step = name => async () => {
    calls.push(name);
    if (failure === name) throw new Error('synthetic private fixture');
  };
  const syncStep = name => () => {
    calls.push(name);
    if (failure === name) throw new Error('synthetic private fixture');
  };
  const {clearPrivateAccountCache, saveState} = compile(storageSource, ['clearPrivateAccountCache', 'saveState'], {
    AsyncStorage: {multiRemove: step('private-cache'), multiSet: step('save-state')},
    clearAllStudyProgress: step('study-cache'),
    console: {error: code => { errorCodes.push(code); assert.ok(['SEKRET_STORAGE_CLEAR_PRIVATE_ACCOUNT_CACHE_FAILED', 'SEKRET_STORAGE_SAVE_STATE_FAILED'].includes(code)); }},
  });
  const {endAuthenticatedSession} = compile(sessionSource, ['endAuthenticatedSession'], {
    clearProfileIdentityCache: step('identity-cache'),
    consentService: { reset: syncStep('consent-reset') },
    clearPrivateAccountCache,
    disableCurrentPushToken: step('push'),
    getSupabase: () => ({auth: {signOut: async () => {
      calls.push('sign-out');
      return {error: failure === 'sign-out' ? new Error('synthetic sign-out failure') : null};
    }}}),
  });
  return {endAuthenticatedSession, clearPrivateAccountCache, saveState, calls, errorCodes};
}

test('normal explicit logout completes existing cache cleanup before ending authentication', async () => {
  const f = fixture();
  await f.endAuthenticatedSession();
  assert.deepEqual(f.calls, ['push', 'identity-cache', 'private-cache', 'study-cache', 'consent-reset', 'sign-out']);
});

test('explicit logout refuses to end authentication if any required cleanup fails', async () => {
  for (const failure of ['push', 'identity-cache', 'private-cache', 'study-cache', 'consent-reset']) {
    const f = fixture(failure);
    await assert.rejects(f.endAuthenticatedSession());
    assert.ok(!f.calls.includes('sign-out'));
    if (failure.endsWith('cache') && failure !== 'identity-cache') {
      await assert.rejects(f.clearPrivateAccountCache({strict:true}), /^Error: SEKRET_STORAGE_CLEAR_PRIVATE_ACCOUNT_CACHE_FAILED$/);
    }
  }
});

test('external sign-out cleanup retains its best-effort contract; strict callers get a fixed error', async () => {
  const f = fixture('private-cache');
  await f.clearPrivateAccountCache();
  await assert.rejects(f.clearPrivateAccountCache({strict:true}), /^Error: SEKRET_STORAGE_CLEAR_PRIVATE_ACCOUNT_CACHE_FAILED$/);
});

test('saveState remains best effort when local persistence fails', async () => {
  const f = fixture('save-state');
  await f.saveState({fixture: 'synthetic'});
  assert.deepEqual(f.calls, ['save-state']);
  assert.deepEqual(f.errorCodes, ['SEKRET_STORAGE_SAVE_STATE_FAILED']);
});
