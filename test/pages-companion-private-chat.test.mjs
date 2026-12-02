import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Static regression coverage only. Live auth, Supabase RLS, device behavior,
// and production privacy still require separate runtime evidence.
const pages = readFileSync('app/(teen)/pages/index.tsx', 'utf8');
const chat = readFileSync('app/(teen)/companion-chat.tsx', 'utf8');
const layout = readFileSync('app/(teen)/_layout.tsx', 'utf8');

test('Pages offers the five companion choices with the existing points gate', () => {
  for (const id of ['raylene', 'rylane', 'cloud', 'night', 'oracle']) {
    assert.match(pages, new RegExp("id: '"+id+"'"));
  }
  assert.match(pages, /PAGES_VISUAL_COMPANION_ORDER\.filter\(id => id !== 'me'\)\.map\(id =>/);
  assert.match(pages, /const PAGES_VISUAL_COMPANION_ORDER: CompanionId\[\] = \['rylane', 'raylene', 'cloud', 'night', 'oracle', 'me'\]/);
  assert.match(pages, /const c = COMPANIONS\.find\(entry => entry\.id === id\)!;/);
  assert.match(pages, /\{ id: 'oracle',\s+name: 'Ja'/);
  assert.match(pages, /totalPoints >= COMPANION_UNLOCK_PTS\[c\.id\]/);
  assert.match(pages, /disabled=\{!unlocked\}/);
});

test('Pages passes only the selected companion to a separate temporary chat', () => {
  assert.match(pages, /pathname: '\/\(teen\)\/companion-chat'/);
  assert.match(pages, /params: \{ companion: c\.id, surface: 'pages' \}/);
  assert.doesNotMatch(pages, /params: \{[^\n]*(journalText|entries|mediaUri|entryId)/);
  assert.match(pages, /Your page and unsent draft stay here/);
});

test('Pages save no longer copies private entries into implicit long-term companion memory', () => {
  assert.doesNotMatch(pages, /updateSekretMemory\(/);
  assert.match(pages, /syncJournal\(entry\)/);
  assert.match(pages, /sendCompanionMessage\(\{/);
  assert.match(pages, /!aiCompanion\) return;/);
});

test('Pages-initiated chat bypasses automatic history reads and writes', () => {
  assert.match(chat, /const isTemporaryPagesChat = surface === 'pages'/);
  assert.match(chat, /if \(!isTemporaryPagesChat\) await persistHistory\(storageKey, next\)/);
  assert.match(chat, /if \(isTemporaryPagesChat\) \{\s*setMsgs\(\[welcome\]\);\s*return;/);
  assert.match(chat, /await persistConversation\(withUser\)/);
  assert.match(chat, /await persistConversation\(final\)/);
  assert.match(chat, /This Pages chat isn't added to local chat history/);
});

test('Ja uses the legacy oracle id and canonical Se\'kret engine, not Suhana', () => {
  assert.match(chat, /const companionId = toCompanionId\(companionKey\)/);
  assert.match(chat, /companionId === 'sekret'/);
  assert.match(chat, /name: 'Ja'/);
  assert.match(chat, /const portrait = companionId === 'sekret' \? null/);
  assert.match(chat, /companionId === 'sekret' \? undefined : getRoomBg/);
  assert.doesNotMatch(chat, /message was saved/);
});

test('existing teen route guard continues wrapping both Pages and companion-chat', () => {
  assert.match(layout, /Tabs\.Screen name="pages"/);
  assert.match(layout, /Tabs\.Screen name="companion-chat"/);
  assert.match(layout, /profileComplete/);
  assert.match(layout, /if \(effectiveUserSide !== 'teen'\)/);
});

test('temporary Pages conversation does not read or write stored personal context', () => {
  const engine = readFileSync('src/features/sekret/companionEngine.ts', 'utf8');
  const builder = readFileSync('src/services/ai/buildReplyRequest.ts', 'utf8');
  assert.match(engine, /ephemeral:\s*input\.surface === 'pages'/);
  assert.match(builder, /ctx\.ephemeral\s*\? \[DEFAULT_TEEN_RELATIONSHIP_PROFILE,/);
  assert.match(builder, /if \(!ctx\.ephemeral\) await saveTeenRelationshipProfile\(relationship\)/);
  assert.match(builder, /const memory: Record<string, unknown> = ctx\.ephemeral \? \{\} : \{/);
  assert.match(chat, /if \(isTemporaryPagesChat\) return;\s*let active = true;\s*AsyncStorage\.getItem\('teen_profile_data'\)/);
});

test('companion failure remains auditable and never reports a saved message incorrectly', () => {
  assert.match(chat, /console\.warn\('COMPANION_REPLY_DELIVERY_UNCONFIRMED'\)/);
  assert.doesNotMatch(chat, /message was saved/);
});


test('temporary chat exits before cloud history lookup and cannot sync a cloud session', () => {
  assert.match(chat, /if \(isTemporaryPagesChat\) \{\s*setMsgs\(\[welcome\]\);\s*return;\s*\}\s*\(async \(\) => \{\s*const saved = await loadHistory/);
  assert.match(chat, /if \(!isTemporaryPagesChat\) \{\s*sessionCountRef\.current \+= 1;\s*syncOracleSession\(/);
  assert.equal((chat.match(/\bsyncOracleSession\(/g) || []).length, 1);
  assert.match(chat, /<CompanionChatSession key=\{JSON\.stringify\(\[companionKey, surface\]\)\}/);
  assert.match(chat, /mood: isTemporaryPagesChat \? undefined/);
  assert.match(chat, /teenGender: isTemporaryPagesChat \? null/);
  assert.match(chat, /Sent messages are processed to generate AI replies/);
});
