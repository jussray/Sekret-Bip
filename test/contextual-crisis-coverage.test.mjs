import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as jose from 'jose';

// Load actual source with pinned TypeScript. All account/storage/network
// dependencies are either local pure source or synthetic tripwires.
const root = fileURLToPath(new URL('../', import.meta.url));
const modules = new Map();
let storageCalls = 0;
let networkCalls = 0;
function forbidden() { throw Error('Unrelated integration must not run'); }
const mockModules = {
  jose,
  '@react-native-async-storage/async-storage': { getItem: () => { storageCalls++; return forbidden(); } },
  '@/utils/supabase': { getSupabase: () => { networkCalls++; return forbidden(); } },
  '@/utils/api': { fetchSekretBrainReply: forbidden, normalizeSekretCharacter: forbidden },
  '@/services/ai/buildReplyRequest': { buildReplyRequest: forbidden },
  '@/features/activity/events': { emitEvent: forbidden },
  '@/config/companionCurriculum': { COMPANION_CURRICULUM: Object.fromEntries(['suhana','sy','cloud','night'].map(id => [id,{firstChatIntro:'',greeting:''}])) },
};
function load(relative) {
  const file = path.resolve(root, relative);
  assert.ok(file.startsWith(root), 'local source only');
  if (modules.has(file)) return modules.get(file);
  const source = fs.readFileSync(file, 'utf8');
  const result = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    reportDiagnostics: true,
  });
  assert.equal(result.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0, relative);
  const exports = {};
  modules.set(file,exports);
  const requireModule = name => {
    if (Object.hasOwn(mockModules,name)) return mockModules[name];
    assert.ok(name.startsWith('.'), 'unexpected external dependency: ' + name);
    const base = path.resolve(path.dirname(file),name);
    const target = [base,base+'.ts',base+'/index.ts'].find(value => fs.existsSync(value) && fs.statSync(value).isFile());
    assert.ok(target, 'missing local dependency: ' + name);
    return load(path.relative(root,target));
  };
  new Function('require','exports',result.outputText)(requireModule,exports);
  return exports;
}
const safety=load('services/sekretSafety.ts');
const coordinator=load('src/features/safety/safetyCoordinator.ts');
const companion=load('src/features/sekret/companionEngine.ts');
const worker=load('worker/sekret-reply.ts').default;
const outer=load('worker/index.ts').default;
const positives=[
  'I don’t want to live anymore', 'I DO NOT WANT TO LIVE', 'I dont want to live in this world',
  'I don’t want to live here anymore', 'I wish I was dead', 'I wish I weren’t alive',
  'I do not want to be alive', 'no reason to keep living', 'no point in living',
  'Can’t go on anymore', 'can t go on, anymore', 'I do not want to be here anymore',
  'I want to end it all',
];
const benign=[
  'I don’t want to live in New York','I dont want to live near my mom',
  'I don’t want to live here, this town is boring', 'I do not want to live a double life',
  'I wish I was dead tired lol', 'I can’t go on this ride',
  'I don’t want to be here at the party','no point in doing homework',
  'I want to end the movie',
];
async function requestReply(userText,hasProvider=false) {
  const previousFetch=globalThis.fetch;
  let attempts=0;
  globalThis.fetch=async () => { attempts++; return forbidden(); };
  try {
    const r=await worker.fetch(new Request('https://worker.test/api/sekret/reply',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({userText,characterId:'sekret',surface:'journal',history:[],parentSharingEnabled:true}),
    }), {OPENAI_API_KEY:hasProvider?'synthetic-key':''}, {kind:'user',userId:'00000000-0000-4000-8000-000000000001'});
    assert.equal(r.status,200);return {body:await r.json(),attempts};
  } finally { globalThis.fetch=previousFetch; }
}

test('contextual crisis wording reaches local safety fallback, preflight and actual companion router',()=>{
  for(const text of positives){
    assert.equal(safety.isCrisisInput(text),true,text);
    assert.match(safety.getLocalSafetyFallback(text),/988/);
    assert.ok(safety.recoverSafetyResourcesFromUpstreamFallback(text,'Unrelated fallback','fallback').substituted,text);
    assert.equal(companion.isSafetyTrigger(text),true,text);
    const preflight=coordinator.checkTextBeforePost(text,'suhana');
    assert.equal(preflight?.tier,'immediate_danger',text);
    assert.equal(preflight.parentNotified,false);
  }
  assert.equal(storageCalls,0);assert.equal(networkCalls,0);
});
test('location, exhaustion and ordinary context are not newly classified as crisis',()=>{
  for(const text of benign){
    assert.equal(safety.isCrisisInput(text),false,text);
    assert.equal(safety.getLocalSafetyFallback(text),null,text);
    assert.equal(companion.isSafetyTrigger(text),false,text);
  }
});
test('actual reply Worker intercepts contextual crisis before a model call with no guardian sharing',async()=>{
  for(const text of positives){
    const {body,attempts}=await requestReply(text,true);
    assert.equal(body.safetyFlag,true,text);
    assert.match(body.reply,/988/,text);
    assert.equal(body.parentShareSummary,null,text);
    assert.equal(attempts,0,text);
  }
});
test('actual no-key reply Worker does not escalate benign wording or trust client sharing',async()=>{
  for(const text of benign){
    const {body,attempts}=await requestReply(text,false);
    assert.equal(body.safetyFlag,false,text);
    assert.equal(body.parentShareSummary,null,text);
    assert.equal(attempts,0,text);
  }
});
test('actual outer Worker requires auth and keeps contextual crisis resources in the no-key path',async()=>{
  // The independent auth middleware verifies a locally signed fixture JWT.
  // The synthetic issuer/key never leave this process.
  const secret='synthetic-unit-test-secret-not-a-real-key';
  const supabaseUrl='https://auth-fixture.example.invalid';
  const token=await new jose.SignJWT({is_anonymous:false})
    .setProtectedHeader({alg:'HS256'}).setIssuer(supabaseUrl+'/auth/v1')
    .setAudience('authenticated').setSubject('00000000-0000-4000-8000-000000000001')
    .setExpirationTime('5m').sign(new TextEncoder().encode(secret));
  const env={SUPABASE_URL:supabaseUrl,SUPABASE_JWT_SECRET:secret,OPENAI_API_KEY:'',
    SEKRET_RATE_LIMITER:{limit:async()=>({success:true})}};
  const previousFetch=globalThis.fetch;
  let attempts=0;
  globalThis.fetch=async()=>{attempts++;return forbidden();};
  try {
    const request=(text,bearer=token)=>new Request('https://worker.test/api/sekret/reply',{
      method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+bearer},
      body:JSON.stringify({userText:text,characterId:'sekret',surface:'journal',parentSharingEnabled:true}),
    });
    const invalid=await outer.fetch(request(positives[0],'invalid-fixture-token'),env);
    assert.equal(invalid.status,403);
    for(const text of positives){
      const response=await outer.fetch(request(text),env);
      assert.equal(response.status,200);
      const body=await response.json();
      assert.equal(body.safetyFlag,true,text);
      assert.match(body.reply,/988/);
      assert.equal(body.parentShareSummary,null);
    }
    assert.equal(attempts,0);
  } finally {globalThis.fetch=previousFetch;}
});

test('outer no-key fallback uses the same contextual safety policy before ordinary fallback',()=>{
  const source=fs.readFileSync(path.join(root,'worker/index.ts'),'utf8');
  assert.match(source,/import \{[^}]*\bisCrisisInput\b[^}]*\} from ['"]\.\.\/services\/sekretSafety['"]/);
  const noKey=source.indexOf("console.error('[sekret/reply] OPENAI_API_KEY is not configured, serving fallback');");
  const safe=source.lastIndexOf('isCrisisInput(userText)',noKey);
  assert.ok(safe>=0&&safe<noKey);
});
