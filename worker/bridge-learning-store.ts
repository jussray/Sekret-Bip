export interface BridgeLearningStoreEnv { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string; }
export interface BridgeLearningSessionRow { id:string; parent_link_id:string; teen_user_id:string; parent_user_id:string; subject:string; topic:string; state:string; initiated_by:string; accepted_by:string|null; accepted_at:string|null; revoked_at:string|null; expires_at:string|null; }
interface ParentLinkRow { id:string; teen_user_id:string; parent_user_id:string|null; status:string; is_active:boolean; }
type BridgeFetch=(input:RequestInfo|URL,init?:RequestInit)=>Promise<Response>;
function config(env:BridgeLearningStoreEnv){const url=env.SUPABASE_URL?.replace(/\/$/,'');const key=env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!key)throw new Error('supabase_not_configured');return{url,key}}
function headers(key:string){return{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'}}
export function createBridgeLearningStore(env:BridgeLearningStoreEnv,fetchImpl:BridgeFetch=fetch){
 async function fetchAuthorizedSession(sessionId:string,userId:string):Promise<BridgeLearningSessionRow|null>{
  const {url,key}=config(env);
  const sessionResponse=await fetchImpl(`${url}/rest/v1/bridge_learning_sessions?id=eq.${encodeURIComponent(sessionId)}&or=(teen_user_id.eq.${encodeURIComponent(userId)},parent_user_id.eq.${encodeURIComponent(userId)})&select=id,parent_link_id,teen_user_id,parent_user_id,subject,topic,state,initiated_by,accepted_by,accepted_at,revoked_at,expires_at`,{headers:headers(key)});
  if(!sessionResponse.ok)throw new Error('learning_session_lookup_failed');
  const sessions=await sessionResponse.json() as BridgeLearningSessionRow[]; const row=sessions[0]??null;
  if(!row||row.id!==sessionId||(row.teen_user_id!==userId&&row.parent_user_id!==userId)||row.revoked_at||!['working_together','teen_stumped','parent_stumped','both_stumped','sekret_teaching','trying_again','teach_back'].includes(row.state))return null;
  const recipient=row.initiated_by==='teen'?row.parent_user_id:row.initiated_by==='parent'?row.teen_user_id:null;
  if(!recipient||row.accepted_by!==recipient||!row.accepted_at||!Number.isFinite(Date.parse(row.accepted_at))||Date.parse(row.accepted_at)>Date.now())return null;
  if(row.expires_at){const expiry=Date.parse(row.expires_at);if(!Number.isFinite(expiry)||expiry<=Date.now())return null;}
  const linkResponse=await fetchImpl(`${url}/rest/v1/parent_links?id=eq.${encodeURIComponent(row.parent_link_id)}&teen_user_id=eq.${encodeURIComponent(row.teen_user_id)}&parent_user_id=eq.${encodeURIComponent(row.parent_user_id)}&status=eq.active&is_active=eq.true&select=id,teen_user_id,parent_user_id,status,is_active`,{headers:headers(key)});
  if(!linkResponse.ok)throw new Error('parent_link_lookup_failed');
  const links=await linkResponse.json() as ParentLinkRow[];
  const link=links[0];
  if(!link||link.id!==row.parent_link_id||link.teen_user_id!==row.teen_user_id||link.parent_user_id!==row.parent_user_id||link.status!=='active'||link.is_active!==true)return null;
  const enrollmentResponse=await fetchImpl(`${url}/rest/v1/bridge_learning_rollout?parent_link_id=eq.${encodeURIComponent(row.parent_link_id)}&select=parent_link_id`,{headers:headers(key)});
  if(!enrollmentResponse.ok)throw new Error('learning_enrollment_lookup_failed');
  const enrollments=await enrollmentResponse.json() as Array<{parent_link_id:string}>;
  if(!Array.isArray(enrollments)||enrollments.length!==1||enrollments[0]?.parent_link_id!==row.parent_link_id)return null;
  return row;
 }
 return Object.freeze({fetchAuthorizedSession});
}
