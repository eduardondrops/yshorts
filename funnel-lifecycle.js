import {visualAssetSources} from './visuals.js';
const fail=(status,code,message)=>{throw Object.assign(Error(message),{status,code});};
const wid=env=>env.workspaceId||'main';
const table=env=>wid(env)==='main'?'workspace':'account_workspaces';
const publicationId=(env,id)=>wid(env)==='main'?id:wid(env)+':'+id;
function identify(funnelId,revision){if(typeof funnelId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(funnelId)||!Number.isSafeInteger(revision)||revision<=0)fail(422,'FUNNEL_ACTION','Identificador ou revisão do funil inválidos.');}
function assertRevision(row,revision){if(row.revision!==revision)fail(409,'REVISION_CONFLICT','Outra aba alterou seu espaço. Recarregue antes de continuar.');}
function mediaIds(funnels,products=[]){const ids=new Set();for(const f of funnels)for(const n of f.graph.nodes){if(n.mediaId)ids.add(n.mediaId);for(const src of visualAssetSources(n))if(src.startsWith('/media/'))ids.add(src.slice(7));}for(const p of products)if(p.image?.startsWith('/media/'))ids.add(p.image.slice(7));return ids;}
function update(env,state,revision){return env.DB.prepare('UPDATE '+table(env)+' SET data=?,revision=CASE WHEN revision=? THEN revision+1 ELSE 0 END,updated_at=unixepoch() WHERE id=?').bind(JSON.stringify(state),revision,wid(env));}
async function batch(env,statements){try{await env.DB.batch(statements);}catch{fail(409,'FUNNEL_CONFLICT','A alteração não foi concluída. Recarregue seu espaço e tente novamente.');}}
export async function listDeletedFunnels(env){const r=await env.DB.prepare("SELECT funnel_id,deleted_at,json_extract(data,'$.funnel.name') name,json_array_length(data,'$.funnel.graph.nodes') steps FROM deleted_funnels WHERE workspace_id=? ORDER BY deleted_at DESC LIMIT 100").bind(wid(env)).all();return {items:r.results};}
export async function deleteFunnel(env,{funnelId,revision},{workspace,validateConfig}){
 identify(funnelId,revision);const row=await workspace(env);assertRevision(row,revision);const state=structuredClone(row.state),f=state.funnels.find(f=>f.id===funnelId);if(!f)fail(404,'FUNNEL_NOT_FOUND','Funil não encontrado neste espaço.');
 const referenced=mediaIds([f]),archive={funnel:f,domains:state.domains.filter(d=>d.funnelId===funnelId),pendingMedia:(state.pendingMedia||[]).filter(m=>referenced.has(m.id))};
 state.funnels=state.funnels.filter(f=>f.id!==funnelId);state.domains=state.domains.filter(d=>d.funnelId!==funnelId);if(state.currentId===funnelId)state.currentId=state.funnels[0]?.id||null;
 const keep=mediaIds(state.funnels,state.products);state.pendingMedia=(state.pendingMedia||[]).filter(m=>!referenced.has(m.id)||keep.has(m.id));state.media=(state.media||[]).filter(m=>!m.pending||state.pendingMedia.some(p=>p.id===m.id));state.events=[];validateConfig(structuredClone(state));
 await batch(env,[update(env,state,revision),env.DB.prepare('INSERT INTO deleted_funnels(workspace_id,funnel_id,data) VALUES(?,?,?) ON CONFLICT(workspace_id,funnel_id) DO UPDATE SET data=excluded.data,deleted_at=unixepoch()').bind(wid(env),funnelId,JSON.stringify(archive)),env.DB.prepare('UPDATE publications SET enabled=0 WHERE funnel_id=? AND workspace_id=?').bind(publicationId(env,funnelId),wid(env)),env.DB.prepare('UPDATE visitor_sessions SET expires_at=min(expires_at,unixepoch()) WHERE funnel_id=? AND workspace_id=?').bind(funnelId,wid(env))]);
 return {ok:true,revision:revision+1,currentId:state.currentId,deleted:{id:funnelId,name:f.name}};
}
export async function restoreFunnel(env,{funnelId,revision},{workspace,validateConfig}){
 identify(funnelId,revision);const row=await workspace(env);assertRevision(row,revision);const saved=await env.DB.prepare('SELECT data FROM deleted_funnels WHERE workspace_id=? AND funnel_id=?').bind(wid(env),funnelId).first();if(!saved)fail(404,'FUNNEL_NOT_FOUND','Este funil não está na sua lixeira.');
 const state=structuredClone(row.state),archive=JSON.parse(saved.data),f=structuredClone(archive.funnel);if(state.funnels.some(old=>old.id===f.id))fail(409,'FUNNEL_EXISTS','Já existe um funil com este identificador no seu espaço.');
 f.published=null;f.revision=(f.revision||0)+1;const base=(f.slug||'funil-restaurado').slice(0,65);let slug=base,index=1;while(state.funnels.some(old=>old.slug===slug))slug=base+'-restaurado-'+index++;f.slug=slug;
 if(f.productId&&!state.products.some(p=>p.id===f.productId))f.productId='';state.funnels.push(f);state.currentId=f.id;state.events=[];
 let restoredDomains=0;for(const d of archive.domains||[])if(!state.domains.some(old=>old.hostname===d.hostname&&old.path===d.path)){state.domains.push({...d,id:state.domains.some(old=>old.id===d.id)?crypto.randomUUID():d.id});restoredDomains++;}
 state.pendingMedia||=[];for(const m of archive.pendingMedia||[])if(!state.pendingMedia.some(p=>p.id===m.id))state.pendingMedia.push(m);validateConfig(structuredClone(state));
 if(new TextEncoder().encode(JSON.stringify(state)).length>700000)fail(422,'WORKSPACE_LIMIT','Seu espaço está grande demais para restaurar este funil.');
 await batch(env,[update(env,state,revision),env.DB.prepare('DELETE FROM deleted_funnels WHERE workspace_id=? AND funnel_id=?').bind(wid(env),funnelId),env.DB.prepare('UPDATE publications SET enabled=0 WHERE funnel_id=? AND workspace_id=?').bind(publicationId(env,funnelId),wid(env))]);
 return {ok:true,revision:revision+1,funnelId:f.id,restoredDomains,published:false};
}