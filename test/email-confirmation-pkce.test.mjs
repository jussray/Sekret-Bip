import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const source = read('src/features/auth/emailConfirmation.ts');
const login = read('app/(auth)/login.tsx');

function parseCallback(url) {
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const context = {
    module,
    exports: module.exports,
    require(name) {
      if (name === 'react-native') return { Platform: { OS: 'ios' } };
      if (name === 'expo-linking') return { createURL: (path) => 'sekretbip://' + path };
      throw new Error('Unexpected dependency: ' + name);
    },
    URL,
    URLSearchParams,
  };
  vm.runInNewContext(js, context, { filename: 'emailConfirmation.js', timeout: 2000 });
  return JSON.parse(JSON.stringify(module.exports.parseEmailConfirmationUrl(url)));
}

test('native signup confirmation accepts PKCE authorization code in query', () => {
  assert.deepEqual(parseCallback('sekretbip://login?emailConfirmed=1&side=teen&code=once-123'), {
    kind: 'code', code: 'once-123',
  });
});

test('native signup confirmation accepts PKCE code in URL fragment', () => {
  assert.deepEqual(parseCallback('sekretbip://login?emailConfirmed=1#code=once-456'), {
    kind: 'code', code: 'once-456',
  });
});

test('provider error takes precedence over any returned credential', () => {
  assert.deepEqual(parseCallback('sekretbip://login?code=once-123&error=access_denied'), {
    kind: 'error', message: 'This confirmation link is invalid or expired.',
  });
});

test('implicit callback and missing credentials remain supported', () => {
  assert.deepEqual(parseCallback('sekretbip://login#access_token=a&refresh_token=b'), {
    kind: 'tokens', accessToken: 'a', refreshToken: 'b',
  });
  assert.deepEqual(parseCallback('sekretbip://login?emailConfirmed=1'), { kind: 'missing' });
});

test('native PKCE exchange precedes authorization bootstrap and does not alter web auto-detection', () => {
  assert.match(login, /if \(parsed\.kind === 'code'\) \{[\s\S]*?supabase\.auth\.exchangeCodeForSession\(parsed\.code\)/);
  const codeIndex = login.indexOf('exchangeCodeForSession(parsed.code)');
  const sessionIndex = login.indexOf('await supabase.auth.getSession()');
  const bootstrapIndex = login.indexOf('await fetchPostAuthBootstrap(preferredSide)', codeIndex);
  assert.ok(codeIndex >= 0 && sessionIndex > codeIndex && bootstrapIndex > sessionIndex);
  assert.match(login, /if \(Platform\.OS !== 'web'\) \{/);
});
