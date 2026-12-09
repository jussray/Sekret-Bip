// Candidate Worker handler. No default provider or authentication; never deploy test fixtures.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const thresholds=[13,16,18];
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}});
class DeadlineError extends Error {}
async function within(ms,work){
 const controller=new AbortController();let timer;
 try{return await Promise.race([Promise.resolve().then(()=>work(controller.signal)),new Promise((_,reject)=>{timer=setTimeout(()=>{reject(new DeadlineError('Deadline exceeded'));controller.abort()},ms)})]);}finally{clearTimeout(timer)}
}
async function readBody(req,signal){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||'')||!req.body)throw Error('invalid');
 const reader=req.body.getReader();const chunks=[];let count=0;
 const abort=()=>{void reader.cancel().catch(()=>{})};signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 try{for(;;){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>1_010_000){await reader.cancel();throw Error('invalid')}chunks.push(value)}}finally{signal.removeEventListener('abort',abort);reader.releaseLock()}
 const bytes=new Uint8Array(count);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
function validChallenge(c){return c&&uuid.test(c.id)&&typeof c.nonce==='string'&&/^[A-Za-z0-9_-]{43}$/.test(c.nonce)&&thresholds.includes(c.threshold)&&Date.parse(c.expires_at)>Date.now()}
export function createWorker({origin,authenticate,store,provider,timeoutMs=10000}){
 if(new URL(origin).origin!==origin||!origin.startsWith('https://')||typeof authenticate!=='function'||!store||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw Error('Invalid configuration');
 const run=work=>within(timeoutMs,work);
 return {async fetch(req){
  const path=new URL(req.url).pathname;
  if(req.method!=='POST'||!['/age/challenge','/age/complete'].includes(path))return response(404,{error:'Not found'});
  if(req.headers.get('origin')!==origin||new URL(req.url).origin!==origin)return response(403,{error:'Origin rejected'});
  let s;try{s=await run(signal=>authenticate(req,signal))}catch{return response(503,{error:'Authentication unavailable'})}
  if(!s||!uuid.test(s.account)||!uuid.test(s.session))return response(401,{error:'Authentication required'});
  const subject={account:s.account,session:s.session};
  if(typeof provider?.sign!=='function'||typeof provider?.verify!=='function')return response(503,{error:'Verification unavailable'});
  let b;try{b=await run(signal=>readBody(req,signal))}catch(e){return response(e instanceof DeadlineError?408:400,{error:'Invalid request'})}
  if(path==='/age/challenge'){
   if(!exact(b,['threshold'])||!thresholds.includes(b.threshold))return response(400,{error:'Invalid request'});
   try{const c=await run(signal=>store.issue(subject,b.threshold,signal));if(!validChallenge(c)||c.threshold!==b.threshold)throw Error('invalid store result');
   const signed=await run(signal=>provider.sign({nonce:c.nonce,threshold:c.threshold,origin,expiresAt:c.expires_at,signal}));
   if(!validChallenge(c)||!exact(signed,['protocol','data'])||typeof signed.protocol!=='string'||!signed.protocol||signed.data==null)throw Error('invalid signed request');
   return response(201,{id:c.id,expiresAt:c.expires_at,request:signed});}catch(e){return response(e?.code==='RATE_LIMIT'?429:503,{error:'Verification unavailable'})}
  }
  if(!exact(b,['id','credential'])||typeof b.id!=='string'||!uuid.test(b.id)||typeof b.credential!=='string'||!b.credential||b.credential.length>1_000_000)return response(400,{error:'Invalid request'});
  let c;try{c=await run(signal=>store.claim(subject,b.id,signal))}catch{return response(503,{error:'Verification unavailable'})}
  if(!validChallenge(c)||c.id!==b.id)return response(400,{error:'Invalid challenge'});
  let verified;try{verified=await run(signal=>provider.verify({credential:b.credential,nonce:c.nonce,threshold:c.threshold,origin,expiresAt:c.expires_at,signal}))}catch(e){return response(e instanceof DeadlineError?503:400,{error:'Verification failed'})}
  if(!verified||verified.nonce!==c.nonce||verified.threshold!==c.threshold||typeof verified.over!=='boolean'||!validChallenge(c))return response(400,{error:'Verification failed'});
  try{const r=await run(signal=>store.record(subject,b.id,verified.over,signal));if(!r||r.threshold!==c.threshold||r.over!==verified.over)throw Error('receipt mismatch');return response(200,{status:r.over?'verified':'not_eligible',threshold:r.threshold,over:r.over,guardianConsentGranted:false})}catch{return response(503,{error:'Verification unavailable'})}
 }};
}
// Legacy service-role JWT transport. Server only. A real authenticator must
// validate the JWT, non-anonymous user, and session before returning subject.
export function createRpcStore({url,serviceKey,fetchImpl=fetch}){
 const endpoint=new URL(url);if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.pathname!=='/'||endpoint.search||endpoint.hash||!serviceKey)throw Error('Invalid store configuration');
 const rpc=async(name,body,signal)=>{const res=await fetchImpl(endpoint.origin+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:serviceKey,authorization:'Bearer '+serviceKey,'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000)});if(!res.ok){const e=Error('Database unavailable');if(res.status===429)e.code='RATE_LIMIT';throw e;}const rows=await res.json();if(!Array.isArray(rows)||rows.length>1)throw Error('Invalid database response');return rows[0]??null};
 const subject=s=>({p_account:s.account,p_session:s.session});
 return {issue:(s,t,signal)=>rpc('wallet_age_issue',{...subject(s),p_threshold:t},signal),claim:(s,id,signal)=>rpc('wallet_age_claim',{...subject(s),p_id:id},signal),record:(s,id,over,signal)=>rpc('wallet_age_record',{...subject(s),p_id:id,p_over:over},signal)};
}
