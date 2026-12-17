export interface BridgeLearningStoreEnv { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string; }
export interface BridgeLearningSessionRow { id:string; teen_user_id:string; parent_user_id:string; subject:string; topic:string; state:string; revoked_at:string|null; expires_at:string|null; }
type BridgeFetch=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>;
function config(env:BridgeLearningStoreEnv){const url=env.SUPABASE_URL?.replace(/\/$/,'');const key=env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!key)throw new Error('supabase_not_configured');return{url,key}}
function headers(key:string){return{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'}}
export function createBridgeLearningStore(env:BridgeLearningStoreEnv,fetchImpl:BridgeFetch=fetch){
 async function fetchAuthorizedSession(sessionId:string,userId:string):Promise<BridgeLearningSessionRow|null>{
  const {url,key}=config(env);
  const response=await fetchImpl(`${url}/rest/v1/bridge_learning_sessions?id=eq.${encodeURIComponent(sessionId)}&or=(teen_user_id.eq.${encodeURIComponent(userId)},parent_user_id.eq.${encodeURIComponent(userId)})&select=id,teen_user_id,parent_user_id,subject,topic,state,revoked_at,expires_at`,{headers:headers(key)});
  if(!response.ok)throw new Error('learning_session_lookup_failed');
  const rows=await response.json() as BridgeLearningSessionRow[]; const row=rows[0]??null;
  if(!row||row.revoked_at||['revoked','expired','declined'].includes(row.state))return null;
  if(row.expires_at&&new Date(row.expires_at).getTime()<=Date.now())return null;
  return row;
 }
 return Object.freeze({fetchAuthorizedSession});
}
