import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../src/screens/DevControlRoomWorkspace.tsx', import.meta.url), 'utf8');
test("projects tab registered", () => assert.ok((s=>s.includes("['overview','projects','missions'")&&s.includes("type Tab = 'overview' | 'projects'"))(source)));
test("founder authorization before project render", () => assert.ok((s=>s.indexOf("if(!isFounderProfile(profile))return")>=0&&s.indexOf("{tab==='projects'&&canViewProjects?<ProjectPortfolio/>:null}")>s.indexOf("if(!isFounderProfile(profile))return"))(source)));
const projectBlock = /^const PROJECTS = \[\r?\n([\s\S]*?)^\] as const;/m;
function configuredProjectUrls(s) {
  const block = projectBlock.exec(s);
  assert.ok(block, 'configured project directory must exist');
  return [...block[1].matchAll(/\burl:\s*'([^']*)'/g)].map(match => match[1]);
}
const expectedProjectUrls = ['https://sekretbip.net', 'https://jussbeautifulhair.com'];
test("public-only project links and status disclaimer", () => {
  assert.deepEqual(configuredProjectUrls(source), expectedProjectUrls);
  assert.ok(source.includes("Release status not verified here"));
});
test('project URL contract rejects a different hostname, path, or extra URL', () => {
  assert.notDeepEqual(configuredProjectUrls(source.replace(expectedProjectUrls[0], expectedProjectUrls[0] + '.example.invalid')), expectedProjectUrls);
  assert.notDeepEqual(configuredProjectUrls(source.replace(expectedProjectUrls[1], 'https://example.invalid/' + expectedProjectUrls[1])), expectedProjectUrls);
  const extra = source.replace(projectBlock, block => block.replace(/\] as const;$/, "{ url: 'https://example.invalid' },\n] as const;"));
  assert.notDeepEqual(configuredProjectUrls(extra), expectedProjectUrls);
});
test("link errors handled", () => assert.ok((s=>s.includes("await Linking.openURL(url)")&&s.includes("Could not open the public project site."))(source)));

const room = readFileSync(new URL('../src/screens/DevControlRoomScreen.tsx', import.meta.url), 'utf8');
const login = readFileSync(new URL('../app/(auth)/login.tsx', import.meta.url), 'utf8');
const bootstrap = readFileSync(new URL('../src/services/auth/postAuthBootstrap.ts', import.meta.url), 'utf8');
test('verified founder sign-in reaches the existing Control Room, not a separate route', () => {
  assert.match(login, /router.replace\(bootstrap.nextRoute/);
  assert.match(bootstrap, /if \(isFounderProfile\(founderProfile\)\) \{[\s\S]*?nextRoute: '\/\(dev\)\/control-room'/);
  assert.match(room, /router.replace\('\/\(auth\)\/login'\)/);
});
test('sign-out or account switching unmounts the previous founder workspace', () => {
  assert.match(room, /isAuthenticated \? session\?\.user\.id : undefined/);
  assert.match(room, /if \(!userId\)[\s\S]*?<FounderControlRoomSession key=\{userId\} userId=\{userId\}/);
  assert.match(room, /setProfile\(value\?\.user_id === userId \? value : null\)/);
  assert.match(room, /<DevControlRoomWorkspace authorizedUserId=\{userId\}/);
});
test('non-founder or mismatched profile cannot select or render Projects', () => {
  assert.match(source, /canViewProjects=profile\?\.role==='founder'&&profile\.user_id===authorizedUserId/);
  assert.match(source, /filter\(t=>t!=='projects'\|\|canViewProjects\)/);
  assert.match(source, /tab==='projects'&&canViewProjects\?<ProjectPortfolio/);
});
