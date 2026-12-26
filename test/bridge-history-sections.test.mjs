import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const helper = readFileSync(new URL('../src/features/bridge/readBridgeHistorySections.ts', import.meta.url), 'utf8');
const { readBridgeHistorySections } = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(helper)).toString('base64'));
const screen = readFileSync(new URL('../screens/BridgeScreen.tsx', import.meta.url), 'utf8');
const user = { id: 'synthetic-user', is_anonymous: false };

function fixture({ failure, throws } = {}) {
  const calls = [];
  const signals = [{id:'signal-fixture'}], shares = [{id:'share-fixture'}], summaries = [{requestId:'summary-fixture'}];
  const reads = {
    signals: async id => { calls.push(['signals',id]); if (throws === 'signals') throw Error('fixture'); return failure === 'signals' ? {ok:false,signals:[],reason:'query-failed'} : {ok:true,signals}; },
    shares: async id => { calls.push(['shares',id]); if (throws === 'shares') throw Error('fixture'); return failure === 'shares' ? {ok:false,shares:[],reason:'query-failed'} : {ok:true,shares}; },
    summaries: async () => { calls.push(['summaries']); if (throws === 'summaries') throw Error('fixture'); return failure === 'summaries' ? {ok:false,code:'server_error',message:'fixture'} : failure === 'summary-config' ? {ok:false,code:'not_configured',message:'fixture'} : {ok:true,value:summaries}; },
  };
  return { reads, calls, signals, shares, summaries };
}

test('disabled summary does not poison authorized core Bridge history, or execute summary read', async () => {
  const f=fixture({throws:'summaries'});
  assert.deepEqual(await readBridgeHistorySections(user,false,f.reads), {
    ok:true, signals:f.signals, shares:f.shares, summaries:[], summaryAvailability:'not_configured',
  });
  assert.deepEqual(f.calls,[['signals',user.id],['shares',user.id]]);
});

test('enabled summary history remains part of complete authorized history', async () => {
  const f=fixture();
  assert.deepEqual(await readBridgeHistorySections(user,true,f.reads), {
    ok:true, signals:f.signals, shares:f.shares, summaries:f.summaries, summaryAvailability:'available',
  });
  assert.deepEqual(f.calls,[['signals',user.id],['shares',user.id],['summaries']]);
});

test('enabled summary errors and actual core failures stay failures, never successful empty reads', async () => {
  for (const [enabled, options] of [[true,{failure:'summaries'}],[true,{failure:'summary-config'}],[true,{throws:'summaries'}],[false,{failure:'signals'}],[false,{failure:'shares'}],[false,{throws:'signals'}]]) {
    const f=fixture(options);
    assert.deepEqual(await readBridgeHistorySections(user,enabled,f.reads),{ok:false,reason:'read_failed'});
  }
});

test('unauthenticated, anonymous, and missing-ID callers never execute any read', async () => {
  for (const denied of [null,{id:'anonymous-fixture',is_anonymous:true},{id:''}]) {
    const f=fixture();
    assert.deepEqual(await readBridgeHistorySections(denied,true,f.reads),{ok:false,reason:'not_authenticated'});
    assert.deepEqual(f.calls,[]);
  }
});

test('screen uses authenticated canonical readers and exposes the disabled optional state without hiding core history', () => {
  assert.match(screen,/if \(authError \|\| !data\.user\?\.id \|\| data\.user\.is_anonymous\)/);
  assert.match(screen,/readBridgeHistorySections\(data\.user, bridgeSummariesEnabled, \{[\s\S]*?signals: myId => fetchBridgeSignalsResult\(myId\),[\s\S]*?shares: myId => fetchBridgeSharesResult\(myId\),[\s\S]*?summaries: fetchTeenBridgeShareHistory,/);
  assert.match(screen,/isRelationshipFeatureAvailable\('bridgeSummaries'\)/);
  assert.match(screen,/if \(!history\.ok\)/);
  assert.match(screen,/setMySignals\(history\.signals\)/);
  assert.match(screen,/setMyShares\(history\.shares\)/);
  assert.match(screen,/Bridge Summary history isn't available yet/);
  assert.match(screen,/disabled=\{sending \|\| !bridgeSummariesEnabled\}/);
  assert.match(screen,/const handleCreateBridgeSummary = \(\) => \{\s*if \(!bridgeSummariesEnabled\) return;/);
  assert.match(screen,/const handleRevokeBridgeSummary = async \(requestId: string\) => \{\s*if \(!bridgeSummariesEnabled\) return;/);
});
