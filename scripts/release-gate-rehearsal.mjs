import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const repository='jussray/Sekret-Bip';
const lanes={
  'front-door':['cloudflare-zone-access-coverage-audit','dual-front-door-contract','front-door-security-telemetry'],
  'provider-topology':['cloudflare-app-binding-authority-audit','cloudflare-pages-branch-authority','cloudflare-worker-identity'],
  'access-routes':['cloudflare-access-coverage-audit','route-access-policy','post-989-access-fail-closed'],
  'deployment-impact':['production-authority-workflow-contracts','production-deploy-branch-guard'],
  'smoke-contract':['production-smoke-workflow-contract','production-release-endpoint-probe','release-metadata'],
};
function requireThat(ok,message){if(!ok)throw new Error(message);}
export function validateEvidence(expected,e){
  requireThat(e && expected.repository===repository && Object.hasOwn(lanes,expected.lane),'missing or invalid scope');
  for(const key of ['repository','head','base','lane'])requireThat(e[key]===expected[key],'mismatch: '+key);
  for(const key of ['head','base'])requireThat(/^[0-9a-f]{40}$/.test(e[key]),'invalid '+key);
  requireThat(e.provider==='cloudflare' && e.scope==='source-contract-only' && e.status==='success','wrong provider, scope or status');
  requireThat(Number.isSafeInteger(e.tests)&&e.tests>0&&e.passed===e.tests&&e.failed===0&&e.skipped===0&&e.todo===0,'incomplete test evidence');
}
export function validateProvider(c){
  const exact=(a,b)=>Array.isArray(a)&&JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
  requireThat(exact(c?.providerInventory?.workers,['bip','sekret-backend'])&&exact(c?.providerInventory?.founderGatedPlannedWorkers,['sekret-backend-alpha'])&&exact(c?.providerInventory?.pages,['sekret-bip'])&&c?.production?.pages?.name==='sekret-bip'&&c?.production?.worker?.name==='sekret-backend'&&c?.nonProduction?.worker?.name==='sekret-backend-alpha'&&c?.nonProduction?.worker?.status==='founder-gated-not-deployed','provider inventory or authority mismatch');
}
export function parseTestSummary(output){
  const result={};
  for(const [label,key] of [['tests','tests'],['pass','passed'],['fail','failed'],['skipped','skipped'],['todo','todo']]){
    const matches=[...output.matchAll(new RegExp('^# '+label+' (\\d+)\\r?$','gm'))];
    requireThat(matches.length===1,'missing or ambiguous TAP summary: '+label);result[key]=Number(matches[0][1]);
  }return result;
}
function run(cmd,args){const p=spawnSync(cmd,args,{encoding:'utf8',maxBuffer:16*1024*1024});requireThat(!p.error&&p.status===0,cmd+' failed: '+(p.error??p.stderr??p.status));return p.stdout;}
async function main(){
  const [lane,head,base]=process.argv.slice(2);const expected={repository:process.env.GITHUB_REPOSITORY,head,base,lane};
  requireThat(expected.repository===repository&&Object.hasOwn(lanes,lane)&&/^[0-9a-f]{40}$/.test(head)&&/^[0-9a-f]{40}$/.test(base),'invalid invocation');
  requireThat(run('git',['rev-parse','HEAD']).trim()===head,'stale checkout');run('git',['merge-base','--is-ancestor',base,head]);
  validateProvider(JSON.parse(readFileSync('config/cloudflare-targets.json','utf8')));
  const output=run(process.execPath,['--test','--test-reporter=tap',...lanes[lane].map(n=>'test/'+n+'.test.mjs')]);
  process.stdout.write(output);
  const e={...expected,scope:'source-contract-only',provider:'cloudflare',status:'success',...parseTestSummary(output)};
  validateEvidence(expected,e);
  if(lane==='deployment-impact'){
    const {classifyProductionImpact}=await import('./classify-production-impact.mjs');
    const paths=run('git',['diff','--name-only','-z',base,head]).split('\0').filter(Boolean);
    e.impact=paths.some(p=>p!==p.trim()||/[\r\n]/.test(p))?{productionImpact:true,reason:'ambiguous-path'}:classifyProductionImpact(paths);
  }
  console.log(JSON.stringify({...e,liveProviderVerified:false,productionDeploymentVerified:false,activationAuthority:false}));
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1]))await main();
