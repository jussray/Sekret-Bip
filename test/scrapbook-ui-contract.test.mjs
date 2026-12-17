import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const componentPath = 'components/rooms/ScrapbookCompanionScene.tsx';
const routePath = 'app/(teen)/scrapbook-check-in.tsx';
const roomPath = 'app/(teen)/room.tsx';
const layoutPath = 'app/(teen)/_layout.tsx';
const routesPath = 'src/teen/routes.ts';
const canonPath = 'docs/SCRAPBOOK_UI_CANON.md';
const referencePath = 'docs/design/reference/scrapbook-evening-sy-reference.jpg';
const e2ePath = 'e2e/scrapbook-companion-check-in.spec.ts';
const workflowPath = '.github/workflows/product-design-playwright-proof.yml';

const component = readFileSync(componentPath, 'utf8');
const wall = readFileSync('components/rooms/RoomWallScrapbook.tsx', 'utf8');
const userRoom = readFileSync('screens/UserRoomScreen.tsx', 'utf8');
const route = readFileSync(routePath, 'utf8');
const room = readFileSync(roomPath, 'utf8');
const layout = readFileSync(layoutPath, 'utf8');
const routes = readFileSync(routesPath, 'utf8');
const canon = readFileSync(canonPath, 'utf8');
const e2e = readFileSync(e2ePath, 'utf8');
const workflow = readFileSync(workflowPath, 'utf8');

test('scrapbook check-in is registered as a hidden teen route and launched from Room', () => {
  assert.match(routes, /scrapbookCheckIn:\s*'\/\(teen\)\/scrapbook-check-in'/);
  assert.match(layout, /<Tabs\.Screen name="scrapbook-check-in" options=\{\{ tabBarButton: \(\) => null, tabBarItemStyle: \{ display: 'none' \} \}\} \/>/);
  assert.match(room, /ScrapbookCheckInLauncher/);
  assert.match(room, /TEEN_ROUTES\.scrapbookCheckIn/);
});

test('scrapbook scene reuses the current companion and existing Pages destination', () => {
  assert.match(route, /selectedSekret/);
  assert.match(route, /useLocalSearchParams/);
  assert.match(route, /requestedCompanion \?\? selectedSekret/);
  assert.match(route, /normalizeScrapbookCompanion/);
  assert.match(route, /pathname:\s*TEEN_ROUTES\.pages/);
  assert.match(route, /companionKey === 'ja' \? 'oracle' : companionKey/);
  assert.doesNotMatch(route, /companion-chat/);
});

test('Ja is the single visible alias of legacy Oracle, never a substitute actor', () => {
  assert.match(component, /raylene:\s*'Suhana'/);
  assert.match(component, /rylane:\s*'Sy'/);
  assert.match(component, /getTeenCompanionAsset\('rylane', 'neutral'\)/);
  assert.match(component, /scrapbook-sy-actor/);
  assert.match(component, /cloud:\s*'Cloud'/);
  assert.match(component, /night:\s*'Night'/);
  assert.doesNotMatch(component, /['"`]Raylene['"`]/);
  assert.doesNotMatch(component, /['"`]Rylane['"`]/);
  assert.match(component, /ja:\s*'Ja'/);
  assert.match(component, /case 'oracle':/);
  assert.match(component, /case 'ja':/);
  assert.match(component, /scrapbook-ja-presence/);
  assert.match(component, /IMAGES\.bgJournal/);
  assert.match(canon, /Ja is Oracle/);
  assert.match(canon, /isolated Ja portrait/);
  const teenPages = readFileSync('app/(teen)/pages/index.tsx', 'utf8');
  const legacyPages = readFileSync('screens/PagesScreen.tsx', 'utf8');
  assert.match(teenPages, /id: 'oracle',\s+name: 'Ja'/);
  assert.match(teenPages, /requested === 'ja' \? 'oracle' : requested/);
  assert.match(legacyPages, /id: 'oracle', label: 'Ja'/);
  const history = readFileSync('app/(teen)/pages/history.tsx', 'utf8');
  const entry = readFileSync('app/(teen)/pages/[id].tsx', 'utf8');
  const discover = readFileSync('app/(teen)/discover.tsx', 'utf8');
  assert.match(history, /oracle:\s*\{ label: 'Ja'/);
  assert.match(entry, /oracle:\s*\{ label: 'Ja'/);
  assert.match(discover, /'night', 'oracle'/);
  assert.match(discover, /id === 'oracle'/);
});

test('Pages keeps Sy a boy and Cloud a glowing cloud, not a human substitute', () => {
  const pages = readFileSync('app/(teen)/pages/index.tsx', 'utf8');
  const theme = readFileSync('constants/theme.base.ts', 'utf8');
  assert.match(pages, /'rylane', 'raylene', 'cloud', 'night', 'oracle', 'me'/);
  assert.match(pages, /id: 'rylane',\s+name: 'Sy'/);
  assert.match(pages, /cardCaption: 'Big Bro Vibes'/);
  assert.match(pages, /getTeenCompanionAsset\('rylane'/);
  assert.match(pages, /pages-sy-boy-portrait/);
  assert.match(theme, /rylaneProfile\s*=\s*rylaneFullbody/);
  assert.match(pages, /id: 'cloud',\s+name: 'Cloud'/);
  assert.match(pages, /neutral:\s*IMAGES\.cloudAvatarNeutral/); 
  assert.match(pages, /pages-cloud-aura/);
  assert.match(pages, /tabRailViewport:/);
  // Keep the mobile-proven compact card geometry so the five companions fit
  // without clipping or pushing the conversation prompt below the first viewport.
  assert.match(pages, /width: 68, height: 132, minHeight: 132/);
  assert.match(pages, /tabRailViewport: \{[^\n]*height: 146, maxHeight: 146/);
  assert.match(pages, /pages-active-companion-prompt/);
  assert.match(pages, /Start talking to \$\{companion\.name\}/);
  assert.match(pages, /pages-night-journal-backdrop/);
  assert.match(pages, /Se’kret Pages ♡/);
  assert.match(pages, /pages-cloud-sprite/);
  assert.match(theme, /cloudAvatarNeutral\s*=\s*cloud;/);
  assert.match(pages, /pages-ja-card-star/);
  assert.match(pages, /cardCaption: 'Guidance'/);
  assert.doesNotMatch(pages, /cardCaption:\s*'Big Sis Vibes'/);
});

test('room art is the screen, the shared scrapbook note is pinned to its wall', () => {
  assert.match(component, /getRoomPhase\(new Date\(\), weatherMode\)/);
  assert.match(component, /<BareRoomRenderer character=\{character as Character\} lightingMode=\{phase\}/);
  assert.match(component, /<RoomWallScrapbook character=\{character\} phase=\{phase\}/);
  assert.match(userRoom, /<BareRoomRenderer/);
  assert.match(userRoom, /<RoomWallScrapbook[\s\S]*?customMessage=\{userRoom\.roomQuote\}/);
  assert.match(userRoom, /room-companion-visual/);
  assert.match(userRoom, /room-companion-hit-target/);
  assert.match(userRoom, /hotspots\.map/);
  assert.match(wall, /pointerEvents="none"/);
  assert.match(wall, /WALL_LINES/);
  assert.match(wall, /PHASE_HEADINGS/);
  assert.match(wall, /customMessage\?\.trim\(\) \|\| copy\.message/);
  assert.match(wall, /you made it through today\./);
  assert.doesNotMatch(component, /scrapbook-photo-well|styles\.polaroid|<ImageBackground source=\{getRoomScene/);
  assert.match(component, /scrapbook-companion-scene/);
  assert.match(component, /scrapbook-bip-cta/);
  assert.match(component, /scrapbook-check-in-launcher/);
  assert.match(component, /scrapbook-cloud-aura/);
  assert.match(component, /shadowColor: '#b7f4ff'/);
});

test('approved Sy evening reference is checked into the design evidence path', () => {
  assert.equal(existsSync(referencePath), true, `${referencePath} must exist`);
  assert.match(canon, /Sy — Evening Check-In/);
  assert.match(canon, /390 × 844/);
  assert.match(canon, /Design QA status:\s*\*\*blocked/i);
});

test('Playwright witnesses the real room art, identity, wall note and Pages handoff', () => {
  assert.match(workflow, /e2e\/scrapbook-companion-check-in\.spec\.ts/);
  assert.match(e2e, /width: 390, height: 844/);
  assert.match(e2e, /Date\.prototype, 'getHours'/);
  assert.match(e2e, /value: \(\) => 18/);
  assert.match(e2e, /scrapbook-check-in\?bipDevSide=teen&companion=sy/);
  assert.match(e2e, /room-production-art/);
  assert.match(e2e, /room-wall-scrapbook/);
  assert.match(e2e, /EVENING CHECK-IN/);
  assert.match(e2e, /you made it through today\./);
  assert.match(e2e, /sy-evening-390x844\.png/);
  assert.match(e2e, /scrapbook-cloud-aura/);
  assert.match(e2e, /toHaveAccessibleName\('Bip with Sy'\)/);
  assert.match(e2e, /syActorBox!\.height/);
  assert.match(e2e, /toHaveURL\(\/\\\/pages/);
});

test('browser handoff witnesses the active Pages companion for Sy and Ja', () => {
  const pages = readFileSync('app/(teen)/pages/index.tsx', 'utf8');
  assert.match(pages, /testID="pages-active-companion-name"[^>]*>\{companion\.name\}<\/Text>/);
  assert.match(e2e, /getByTestId\('pages-active-companion-name'\)\)\.toHaveText\('Sy'\)/);
  assert.match(e2e, /getByTestId\('pages-active-companion-name'\)\)\.toHaveText\('Ja'\)/);
});

test('Pages and immersive Room use the same approved separate actor art, not a flattened composite', () => {
  assert.match(component, /raylene: getTeenCompanionAsset\('raylene', 'neutral'\)/);
  assert.match(component, /rylane: getTeenCompanionAsset\('rylane', 'neutral'\)/);
  assert.match(component, /night: getTeenCompanionAsset\('night', 'neutral'\)/);
  assert.match(component, /cloud: IMAGES\.cloudAvatarNeutral/);
  assert.match(component, /useWindowDimensions\(\)/);
  assert.match(component, /resizeMode="contain"/);
  assert.match(component, /character === 'ja'/);
  assert.match(component, /IMAGES\.bgJournal/);
  const bareRoom = readFileSync('components/rooms/BareRoomRenderer.tsx', 'utf8');
  assert.match(bareRoom, /room-production-art/);
  assert.match(bareRoom, /resized-bg|assets\/images\/archive/);
});

test('Pages consumes each deep link once and only persists actual AI companions', () => {
  const pages = readFileSync('app/(teen)/pages/index.tsx', 'utf8');
  const routeRead = pages.match(/  const \{ companion: companionParam, compose: composeParam, preloadImageUri, preloadVideoUri \} = useLocalSearchParams<\{[\s\S]*?\}>\(\);\n(  const requested =[\s\S]*?  const incoming =[^\n]*\n)  const \[activeTab,/);
  const focus = pages.match(/useFocusEffect\(useCallback\(\(\) => \{([\s\S]*?)\}, \[incoming, requested, setSelectedSekret\]\)\);/);
  const ai = pages.match(/function isAiTab\(id: CompanionId\): id is AiCompanionId \{([\s\S]*?)\n\}/);
  assert.ok(routeRead && focus && ai, 'one parameter read feeds the Pages focus handler');
  assert.equal((pages.match(/useLocalSearchParams</g) ?? []).length, 1);
  const run = new Function('companionParam', 'COMPANIONS', 'setActiveTab', 'setAvatarState', 'setSelectedSekret', 'router',
    'function isAiTab(id) {' + ai[1] + '}\n' + routeRead[1] + focus[1]);
  const ids = ['raylene', 'rylane', 'cloud', 'night', 'me', 'oracle'].map(id => ({ id }));
  for (const [param, tab, pose, stored, clear] of [
    ['ja', 'oracle', 'neutral', undefined, true],
    ['oracle', 'oracle', 'neutral', undefined, true],
    ['me', 'me', 'neutral', undefined, true],
    [['night', 'me'], 'night', 'listening', 'night', true],
    ['cloud', 'cloud', 'listening', 'cloud', true],
    ['not-a-tab', undefined, undefined, undefined, true],
    ['', undefined, undefined, undefined, false],
    [undefined, undefined, undefined, undefined, false],
  ]) {
    const calls = [];
    run(param, ids,
      id => calls.push(['tab', id]),
      value => calls.push(['avatar', value]),
      id => calls.push(['store', id]),
      { setParams: params => calls.push(['clear', params]) });
    assert.deepEqual(calls, [
      ...(tab ? [['tab', tab], ['avatar', pose]] : []),
      ...(stored ? [['store', stored]] : []),
      ...(clear ? [['clear', { companion: '' }]] : []),
    ], JSON.stringify(param));
  }
});

test('scrapbook phase follows focus, active app state, elapsed time and rain theme', () => {
  assert.match(route, /weatherMode=\{theme === 'rain' \? 'rain' : undefined\}/);
  assert.match(component, /useState\(\(\) => getRoomPhase\(new Date\(\), weatherMode\)\)/);
  assert.match(component, /useFocusEffect\(useCallback\(\(\) => \{/);
  assert.match(component, /const refresh = \(\) => setPhase\(getRoomPhase\(new Date\(\), weatherMode\)\);/);
  assert.match(component, /refresh\(\);\s*const timer = setInterval\(refresh, 30_000\)/);
  assert.match(component, /AppState.addEventListener\('change', state => \{\s*if \(state === 'active'\) refresh\(\);/);
  assert.match(component, /clearInterval\(timer\);\s*subscription.remove\(\);/);
  assert.match(component, /\}, \[weatherMode\]\)\);/);
});

test('Night anchor motion follows the shared accessibility setting and cancels on cleanup', () => {
  assert.match(component, /const reduceMotion = useReducedMotion\(\)/);
  assert.match(component, /if \(reduceMotion\) \{\s*nightLeft\.setValue\(target\);/);
  assert.match(component, /Animated\.timing\(nightLeft, \{[\s\S]*?toValue: target,[\s\S]*?useNativeDriver: false/);
  assert.match(component, /return \(\) => movement\.stop\(\)/);
  assert.match(component, /character === 'night' && \{ left: reduceMotion \? currentNightActivity\.left : animatedNightLeft/);
});
