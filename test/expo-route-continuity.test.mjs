import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const locate = file => new URL('../'+file, import.meta.url);
const read = file => readFile(locate(file), 'utf8');

test('Expo remains on the existing router and retains scoped screen registration', async () => {
  const packageJson = JSON.parse(await read('package.json'));
  assert.equal(packageJson.main, 'expo-router/entry');
  for (const group of ['(teen)', '(parent)']) {
    const source = await read('app/'+group+'/_layout.tsx');
    for (const [, route] of source.matchAll(/<Tabs\.Screen\s+name="([^"]+)"/g)) {
      const files = ['app/'+group+'/'+route+'.tsx','app/'+group+'/'+route+'/index.tsx'];
      const hits = await Promise.allSettled(files.map(file => access(locate(file))));
      assert.equal(hits.filter(hit => hit.status === 'fulfilled').length, 1, group+'/'+route);
    }
  }
});

test('discovery and founder preview use the canonical guarded companion route', async () => {
  const discover = await read('app/(teen)/discover.tsx');
  const preview = await read('src/constants/founderPreview.ts');
  assert.match(discover, /if \(!unlocked\) return;/);
  assert.match(discover, /id === 'oracle' \? TEEN_ROUTES\.pages : TEEN_ROUTES\.companionChat/);
  assert.match(discover, /params: \{ companion: id \}/);
  assert.doesNotMatch(discover + preview, /\/\(teen\)\/chat(?:\/|['"`])/);
  await access(locate('app/(teen)/companion-chat.tsx'));
});

test('every verification hold lands on a non-content route rather than a missing screen', async () => {
  const policy = await read('src/services/routeAccess.ts');
  for (const route of ['(auth)/suspended', '(safety)/manual-review']) {
    assert.ok(policy.includes("redirectTo: '/"+route+"'"));
    assert.match(await read('app/'+route+'.tsx'), /<AccountAccessNotice mode=/);
  }
  const notice = await read('src/components/account/AccountAccessNotice.tsx');
  assert.doesNotMatch(notice, /AsyncStorage|useAppContext|useVerificationContext|getSupabase|fetch\(/);
  assert.match(notice, /router\.replace\('\/\(auth\)\/logout'\)/);
  assert.match(await read('app/(protected)/_layout.tsx'), /router\.replace\('\/\(auth\)\/login'\)/);
});
