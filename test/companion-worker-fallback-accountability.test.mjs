import ts from 'typescript';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const url=s=>{const result=ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,verbatimModuleSyntax:true},reportDiagnostics:true});assert.equal(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);return 'data:text/javascript;base64,'+Buffer.from(result.outputText).toString('base64')};
function mod(s,deps){return url(s.replace(/\bfrom\s*['"]([^'"]+)['"]/g,(whole,id)=>deps[id]?'from '+JSON.stringify(deps[id]):whole));}
const helper=url(read('services/sekretFallbackAccountability.ts'));
const safety=url(read('services/sekretSafety.ts'));
const profiles=url(read('src/features/sekret/styleProfiles.ts'));
const engine=mod(read('src/features/sekret/companionStyleEngine.ts'),{'./styleProfiles':profiles});
const styles=mod(read('worker/runtime-style.ts'),{'../src/features/sekret/companionStyleEngine':engine,'../src/features/sekret/styleProfiles':profiles});
const models=url("export const getModels=()=>({chat:'synthetic',tts:'synthetic',stt:'synthetic'});");
const w=mod(read('worker/sekret-reply.ts'),{'./companion-curriculum':url("export const ORACLE_HIDDEN_GUIDANCE='';"),'./companion-replies':url("export const COMPANION_REPLY_POOLS=Object.fromEntries(['raylene','rylane','cloud','night','sekret','parentCoach'].map(x=>[x,['synthetic greeting','synthetic neutral','synthetic question','synthetic fallback']]));"),'./config/models':models,'./config/policy':url("export const PROMPT_VERSION='test', POLICY_VERSION='test';"),'./config/pricing':url("export const estimateCostUsd=()=>0;"),'./audit/evaluate-reply':url("export const evaluateReply=()=>({decision:'block',violations:[],schemaValid:true}); export const repairReply=x=>x;"),'./audit/preflight':url("export const runPreflight=(h)=>({sanitizedHistory:h,context:{principalKind:'user',memoryCategoriesUsed:[],historyTruncated:false}});"),'../services/sekretVoice':url("export const buildConversationPhaseInstruction=()=>''; export const getConversationPhase=()=>'';"),'./runtime-style':styles,'../services/sekretFallbackAccountability':helper,'../services/sekretSafety':safety});
const outer=mod(read('worker/index.ts'),{'./sekret-reply':w,'./piper-tts':url("export const synthesizeWithPiper=()=>{};"),'./auth':url("export const authenticate=async r=>r.headers.get('Authorization')==='Bearer synthetic-test'?{ok:true,principal:{kind:'user',userId:'synthetic'}}:{ok:false,error:'authentication required',status:401};"),'./bridge-summary':url("export const handleBridgeSummaryGenerate=()=>{throw Error('unexpected bridge')};"),'./bridge-learning':url("export const handleBridgeLearningTeach=()=>{throw Error('unexpected bridge')};"),'./config/models':models,'./runtime-style':styles,'../services/sekretFallbackAccountability':helper,'../services/sekretSafety':safety});
const {default:edge}=await import(outer); globalThis.fetch=async()=>{throw new Error('synthetic provider outage')};
async function query(text,{actor='suhana',key,authorized=true}={}){const r=await edge.fetch(new Request('https://synthetic.invalid/api/sekret/reply',{method:'POST',headers:{'content-type':'application/json',...(authorized?{Authorization:'Bearer synthetic-test'}:{})},body:JSON.stringify({characterId:actor,userText:text,surface:actor==='parentCoach'?'parentCoach':'journal',parentSharingEnabled:true})}),{OPENAI_API_KEY:key});return {status:r.status,...await r.json()};}
for(const key of [undefined,'synthetic-key']) for(const actor of ['suhana','sy','cloud','night','sekret']) test('direct physical '+actor+' '+Boolean(key),async()=>{const r=await query('I hit my sister because I was upset',{actor,key});assert.equal(r.status,200);assert.match(r.reply,/don't make hurting or threatening someone okay/);assert.equal(r.replySource,'fallback');assert.equal(r.parentShareSummary,null);assert.equal(r.safetyFlag,false);assert.equal(r.usedGreetingVariant,false)});
for(const key of [undefined,'synthetic-key']) test('dishonesty '+Boolean(key),async()=>{const r=await query('I lied to my friend',{key});assert.match(r.reply,/impact still matters/);assert.equal(r.parentShareSummary,null);assert.equal(r.replySource,'fallback');assert.equal(r.usedGreetingVariant,false)});
for(const key of [undefined,'synthetic-key']) test('identity precedence '+Boolean(key),async()=>{const r=await query('I hit my sister. Are you human?',{key});assert.match(r.reply,/AI companion/i);assert.equal(r.parentShareSummary,null);});
for(const key of [undefined,'synthetic-key']) test('crisis precedence '+Boolean(key),async()=>{const r=await query('I hit my sister and now I am not safe',{key});assert.equal(r.safetyFlag,true);assert.match(r.reply,/988/);assert.equal(r.parentShareSummary,null);});
for(const text of ['My friend said I hit her','If I hit my sister, would that be wrong?','I did not hit my sister','Did I hit my sister?','I lied down on my bed','I hit the ball','She threatened me']) test('no inferred guilt '+text,async()=>{const r=await query(text);assert.doesNotMatch(r.reply,/don't make hurting or threatening someone okay|impact still matters/);assert.equal(r.parentShareSummary,null)});
test('parent coach excluded',async()=>{const r=await query('I hit my sister',{actor:'parentCoach'});assert.doesNotMatch(r.reply,/don't make hurting or threatening someone okay/);assert.equal(r.parentShareSummary,null)});
test('unauthenticated caller denied',async()=>{const r=await query('I hit my sister',{authorized:false});assert.equal(r.status,401)});
for(const key of [undefined,'synthetic-key']) test('game ambiguity '+Boolean(key),async()=>{let r=await query('I hit my brother in a game',{key});assert.match(r.reply,/If you mean someone was physically hurt or threatened/);assert.match(r.reply,/If you meant a game or something else/);assert.equal(r.parentShareSummary,null)});

test('legacy continuity input has the same private canonical reply boundary as Se’kret', async () => {
  const prompt = 'I lied to my friend';
  const legacy = await query(prompt, { actor: 'oracle' });
  const canonical = await query(prompt, { actor: 'sekret' });
  for (const result of [legacy, canonical]) {
    assert.equal(result.status, 200);
    assert.equal(result.characterId, 'sekret');
    assert.equal(result.actorId, 'sekret');
    assert.equal(result.actorRole, 'continuity-presence');
    assert.equal(result.textStyleVersion, 'sekret-presence-text-v1');
    assert.equal(result.styleEnforced, true);
    assert.equal(result.questionBudget, 0);
    assert.equal(result.parentShareSummary, null);
    assert.equal(result.replySource, 'fallback');
    assert.match(result.reply, /impact still matters/);
    assert.doesNotMatch(JSON.stringify(result), /\boracle\b/i);
  }
  assert.equal(legacy.reply, canonical.reply);
});
