import {planFunnelImport} from './funnel-import.js';
import {storageStatus} from './storage.js';
const fail=(status,code,message,issues)=>{throw Object.assign(new Error(message),{status,code,issues});};
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v))))).map(x=>x.toString(16).padStart(2,'0')).join('');
function check(plan){if(!plan.ok)fail(422,'IMPORT_INVALID','Revise o arquivo antes de importar.',plan.issues);}
export async function previewFunnelImport(env,{manifest,files=[]},{mediaLibrary}){
 if(!Array.isArray(files)||files.length>200)fail(422,'IMPORT_FILES','Lista de arquivos inválida.');
 const plan=planFunnelImport(manifest,await mediaLibrary(env),files,true,{allowPendingMedia:true,allowDraftGraph:true});check(plan);
 const storage=await storageStatus(env);if(plan.summary.fileBytes>storage.availableBytes)fail(507,'R2_STORAGE_LIMIT',storage.limitMessage);
 if(plan.files.length&&!env.MEDIA)fail(503,'R2_NOT_READY','Conecte o R2 para enviar os arquivos deste funil.');
 return {ok:true,summary:plan.summary,warnings:plan.warnings,files:plan.files,storage};
}
export async function commitFunnelImport(env,{manifest,requestId},{workspace,mediaLibrary,validateConfig}){
 if(typeof requestId!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(requestId))fail(422,'IMPORT_REQUEST','Identificador da importação inválido.');
 const owner=env.workspaceId||'main',fingerprint=await hash(manifest),done=await env.DB.prepare('SELECT * FROM funnel_imports WHERE workspace_id=? AND request_id=?').bind(owner,requestId).first();
 if(done){if(done.manifest_hash!==fingerprint)fail(409,'IMPORT_CHANGED','O arquivo mudou. Confira-o novamente antes de importar.');const current=await workspace(env);if(!current.state.funnels.some(f=>f.id===done.funnel_id))fail(410,'IMPORT_REMOVED','O funil desta importação foi removido. Inicie uma nova importação.');return {ok:true,funnelId:done.funnel_id,revision:current.revision,reused:true};}
 const library=await mediaLibrary(env),plan=planFunnelImport(manifest,library,[],false,{allowPendingMedia:true,allowDraftGraph:true});check(plan);
 const row=await workspace(env),state=structuredClone(row.state),f=plan.funnel;
 f.published=null;f.compliance.legalReview=null;
 const base=(f.slug||'funil-importado').slice(0,70);let slug=base,index=1;while(state.funnels.some(old=>old.slug===slug)||await env.DB.prepare('SELECT funnel_id FROM publications WHERE slug=?').bind((env.account?.publicPrefix||'')+slug).first()){index++;slug=base+'-'+index;}
 f.slug=slug;if(plan.product)state.products.push(plan.product);state.funnels.push(f);state.currentId=f.id;state.events=[];
 state.pendingMedia=[...(state.pendingMedia||[]),...plan.pendingMedia];
 state.media=[...(state.media||[]),...plan.linkedMedia.filter(m=>m.kind==='video')];validateConfig(structuredClone(state));
 if(new TextEncoder().encode(JSON.stringify(state)).length>700000)fail(422,'IMPORT_WORKSPACE_LIMIT','Seu espaço ficou grande demais para esta importação. Reduza as etapas ou os textos do arquivo.');
 const table=owner==='main'?'workspace':'account_workspaces';
 const statements=[env.DB.prepare('UPDATE '+table+' SET data=?,revision=CASE WHEN revision=? THEN revision+1 ELSE 0 END,updated_at=unixepoch() WHERE id=?').bind(JSON.stringify(state),row.revision,owner)];
 for(const m of plan.linkedMedia)statements.push(env.DB.prepare('INSERT INTO linked_media(id,workspace_id,kind,name,src,poster,duration,video_start,video_end) VALUES(?,?,?,?,?,?,?,?,?)').bind(m.id,owner,m.kind,m.name,m.src,m.poster||null,m.duration||0,m.start||0,m.end??null));
 statements.push(env.DB.prepare('INSERT INTO funnel_imports(workspace_id,request_id,manifest_hash,funnel_id) VALUES(?,?,?,?)').bind(owner,requestId,fingerprint,f.id));
 try{await env.DB.batch(statements);}catch{const retry=await env.DB.prepare('SELECT manifest_hash,funnel_id FROM funnel_imports WHERE workspace_id=? AND request_id=?').bind(owner,requestId).first();if(retry?.manifest_hash===fingerprint)return {ok:true,funnelId:retry.funnel_id,reused:true};fail(409,'IMPORT_CONFLICT','Outra aba alterou seu espaço. Tente importar novamente.');}
 return {ok:true,funnelId:f.id,revision:row.revision+1,summary:plan.summary};
}