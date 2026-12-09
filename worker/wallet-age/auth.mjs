// Supabase Auth boundary; trust the claims only after the exact bearer is validated remotely.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function decode(s){if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error('Malformed JWT');return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))))}
export function createSupabaseAuthenticator({url,publishableKey,fetchImpl=fetch,timeoutMs=5000}){
 const endpoint=new URL(url);
 if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.pathname!=='/'||endpoint.search||endpoint.hash||typeof publishableKey!=='string'||!publishableKey||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw Error('Invalid auth configuration');
 const issuer=endpoint.origin+'/auth/v1';
 return async function authenticate(req, callerSignal){
  if(callerSignal?.aborted)throw Error('Authentication unavailable');
  const h=req.headers.get('authorization')||'';
  if(h.length>16384||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(h))return null;
  const token=h.slice(7);let c;try{c=decode(token.split('.')[1])}catch{return null}
  const now=()=>Math.floor(Date.now()/1000);
  if(!c||c.iss!==issuer||c.aud!=='authenticated'||c.role!=='authenticated'||typeof c.sub!=='string'||!uuid.test(c.sub)||typeof c.session_id!=='string'||!uuid.test(c.session_id)||c.is_anonymous!==false||!Number.isInteger(c.exp)||c.exp<=now()||(c.nbf!==undefined&&(!Number.isInteger(c.nbf)||c.nbf>now())))return null;
  const controller=new AbortController();let timer;
  let cancel;
  const cancelled=new Promise((_,reject)=>{cancel=()=>{controller.abort();reject(Error('Authentication unavailable'))}});
  callerSignal?.addEventListener('abort',cancel,{once:true});
  try{
   const work=async()=>{const r=await fetchImpl(issuer+'/user',{headers:{apikey:publishableKey,authorization:h},redirect:'error',cache:'no-store',signal:controller.signal});if([401,403].includes(r.status))return null;if(!r.ok)throw Error('Authentication unavailable');const u=await r.json();if(!u||u.id!==c.sub||u.is_anonymous!==false||c.exp<=now())return null;return {account:c.sub,session:c.session_id}};
   return await Promise.race([work(),cancelled,new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Authentication unavailable'))},timeoutMs)})]);
  }catch{throw Error('Authentication unavailable')}finally{clearTimeout(timer);callerSignal?.removeEventListener('abort',cancel)}
 }
}
