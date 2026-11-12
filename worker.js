import CONSENT_SOURCE from 'consent-source.txt';
import {NOTICE_VERSION,consentContext,recordConsent,purgeExpiredReceipts} from './consent-server.js';
import LEGAL_SOURCE from 'legal-pages-source.txt';
import {publicationDocumentSet,documentSetStatement} from './legal-pages.js';
import {resolvePublicRoute,renderPublicFunnelHTML,renderLegalHTML,renderPlatformPrivacy} from './public-pages.js';
import COMPLIANCE_SOURCE from 'compliance-source.txt';
import {normalizeComplianceState,validateComplianceFormat,validatePublication,buildPublicationDocuments,publicComplianceSnapshot} from './compliance.js';
import STAGE_VIDEO_SOURCE from 'stage-video-source.txt';
import PREVIEW_CONTROLS_SOURCE from 'preview-controls-source.txt';
import PRODUCT_ACTIONS_SOURCE from 'product-actions-source.txt';
import CHECKOUT_SOURCE from 'checkout-source.txt';
import {deleteProduct,restoreProduct,listDeletedProducts} from './product-lifecycle.js';
import HTML from 'index.html';
import APP from 'app-source.txt';
import QUIZ_PLAYBACK_SOURCE from 'quiz-playback-source.txt';
import VIDEO_COVERS_SOURCE from 'video-covers-source.txt';
import MODEL_SOURCE from 'model-source.txt';
import MEDIA_DRAFTS_SOURCE from 'media-drafts-source.txt';
import VIDEO_BATCH_SOURCE from 'video-batch-source.txt';
import FUNNEL_ACTIONS_SOURCE from 'funnel-actions-source.txt';
import FUNNEL_RESULTS_SOURCE from 'funnel-results-source.txt';
import RESULTS_DASHBOARD_SOURCE from 'results-dashboard-source.txt';
import {deleteFunnel,restoreFunnel,listDeletedFunnels} from './funnel-lifecycle.js';
import IMPORT_SOURCE from 'funnel-import-source.txt';
import IMPORT_UI_SOURCE from 'import-ui-source.txt';
import IMPORT_SCHEMA from 'funnel-schema.json';
import {exampleFunnelManifest} from './funnel-import.js';
import {previewFunnelImport,commitFunnelImport} from './importer.js';
import CSS from 'style.css';
import ICON from 'favicon.svg';
import ACCOUNT_ACCESS_SOURCE from 'account-access-source.txt';
import LOGIN_DEMO_PHOTO from 'login-demo-photo.txt';
import {sessionAccount,passwordLogin,registerAccount,resendRegistration,verifyRegistration,emptyAccountWorkspace} from './accounts.js';
import VISUAL_SOURCE from 'visuals-source.txt';
import VISUAL_EDITOR_SOURCE from 'visual-editor-source.txt';
import VISUAL_CSS from 'visual-engine.css';
import {validateVisualNode,visualAssetSources} from './visuals.js';
import {storeMedia,storageStatus} from './storage.js';
import {purgeRemovedVideos} from './video-purge.js';
import {initialState,validateGraph,validateStageTiming,validateAnswerMemory,normalizeDomain,normalizePath} from './model.js';
import {requestEmailLogin,verifyEmailLogin} from './email-auth.js';

const enc=new TextEncoder();
const textAssetETags=new Map();
const now=()=>Math.floor(Date.now()/1000);
const uuid=()=>crypto.randomUUID();
const fail=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32))).map(x=>x.toString(16).padStart(2,'0')).join('');
export async function passwordHash(password,salt){const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:100000,hash:'SHA-256'},key,256);return Array.from(new Uint8Array(bits)).map(x=>x.toString(16).padStart(2,'0')).join('');}
async function equal(a,b){const key=await crypto.subtle.importKey('raw',enc.encode('yshorts-constant-time-comparison'),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);const signature=await crypto.subtle.sign('HMAC',key,enc.encode(a));return crypto.subtle.verify('HMAC',key,signature,enc.encode(b));}
async function bodyJSON(req,max=786432){if(!req.headers.get('Content-Type')?.includes('application/json'))fail(415,'JSON_REQUIRED','Envie JSON.');const reader=req.body?.getReader();if(!reader)fail(400,'INVALID_JSON','Corpo ausente.');const chunks=[];let size=0;while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>max){await reader.cancel();fail(413,'PAYLOAD_LIMIT','Conteúdo grande demais.');}chunks.push(part.value);}const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}try{return JSON.parse(new TextDecoder().decode(bytes));}catch{fail(400,'INVALID_JSON','JSON inválido.');}}
function originGuard(req){const origin=req.headers.get('Origin');if(origin!==new URL(req.url).origin)fail(403,'ORIGIN','Origem da requisição não permitida.');}
function cookie(req){return req.headers.get('Cookie')?.match(/(?:^|;\s*)ys_session=([a-f0-9]{64})(?:;|$)/)?.[1];}
async function isAdmin(req,env){return !!await sessionAccount(req,env);}
async function admin(req,env){const account=await sessionAccount(req,env);if(!account)fail(401,'LOGIN_REQUIRED','Entre para acessar o painel.');return account;}
const workspaceId=env=>env.workspaceId||'main';
const workspaceTable=env=>workspaceId(env)==='main'?'workspace':'account_workspaces';
const publicationId=(env,id)=>workspaceId(env)==='main'?id:workspaceId(env)+':'+id;
async function workspace(env){const table=workspaceTable(env),id=workspaceId(env);const row=await env.DB.prepare('SELECT data,revision FROM '+table+' WHERE id=?').bind(id).first();if(!row){const data=id==='main'?initialState():emptyAccountWorkspace();data.domains=[];data.events=[];await env.DB.prepare('INSERT OR IGNORE INTO '+table+'(id,revision,data) VALUES(?,1,?)').bind(id,JSON.stringify(data)).run();return workspace(env);}return {state:normalizeComplianceState(JSON.parse(row.data)),revision:row.revision};}
export function cleanUTM(value){const result={};for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'])if(typeof value?.[key]==='string')result[key]=value[key].slice(0,150);return result;}
export function validateConfig(state){
 if(!state||state.schemaVersion!==1||!Array.isArray(state.funnels)||!Array.isArray(state.products)||!Array.isArray(state.domains))fail(422,'INVALID_WORKSPACE','Estrutura do projeto inválida.');
 try{validateComplianceFormat(state);}catch(e){fail(422,'COMPLIANCE_FORMAT',e.message);}normalizeComplianceState(state);
 if(state.funnels.length>100||state.products.length>100||state.domains.length>100)fail(422,'LIMIT','Limite de 100 itens atingido.');
 if(state.hiddenDemoIds!==undefined&&(!Array.isArray(state.hiddenDemoIds)||state.hiddenDemoIds.length>4||state.hiddenDemoIds.some(id=>!initialState().media.some(m=>m.id===id))))fail(422,'DEMO_PREFERENCES','Preferência de exemplos inválida.');
 if(state.hiddenMediaIds!==undefined&&(!Array.isArray(state.hiddenMediaIds)||state.hiddenMediaIds.length>2000||state.hiddenMediaIds.some(id=>typeof id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(id))))fail(422,'MEDIA_PREFERENCES','Preferência da biblioteca inválida.');
 if(state.pendingMedia!==undefined&&(!Array.isArray(state.pendingMedia)||state.pendingMedia.length>2000||state.pendingMedia.some(m=>!m||typeof m.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(m.id)||!['video','image'].includes(m.kind)||m.pending!==true||typeof m.name!=='string'||m.name.length>180||m.src!=='/media/'+m.id)))fail(422,'PENDING_MEDIA','Lista de mídias pendentes inválida.');
 const ids=new Set();for(const f of state.funnels){if(typeof f.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(f.id)||ids.has(f.id))fail(422,'FUNNEL_ID','Identificador de funil repetido.');ids.add(f.id);if(!f.name?.trim()||f.name.length>160)fail(422,'FUNNEL_NAME','Informe o nome do funil.');if(f.slug&&!/^[a-z0-9][a-z0-9-]{0,79}$/.test(f.slug))fail(422,'SLUG','Use apenas letras minúsculas, números e hífens no endereço.');for(const v of Object.values(f.theme||{}))if(!/^#[a-f0-9]{6}$/i.test(v))fail(422,'COLOR','Use uma cor hexadecimal válida.');if(!f.graph||f.graph.nodes.length>100)fail(422,'GRAPH_LIMIT','Use até 100 etapas.');for(const n of f.graph.nodes){if(!Number.isFinite(n.x)||!Number.isFinite(n.y))fail(422,'POSITION','Posição de etapa inválida.');n.utm=cleanUTM(n.utm);if(!validateStageTiming(n.timing))fail(422,'STAGE_TIMING','Informe tempos de 0 a 120 segundos para esta etapa.');if(Array.isArray(n.choices)&&n.choices.some(c=>!c||!validateAnswerMemory(c)))fail(422,'ANSWER_MEMORY','Revise os valores e variáveis das respostas.');const visualIssues=validateVisualNode(n);if(visualIssues.length)fail(422,'VISUAL_CONFIG',visualIssues[0].message);}}
 const routes=new Set();for(const d of state.domains){d.hostname=normalizeDomain(d.hostname);d.path=normalizePath(d.path);if(['/admin','/login','/cadastro'].includes(d.path)||d.path.startsWith('/admin/')||d.path.startsWith('/media/'))fail(422,'RESERVED_PATH','Caminho reservado.');const key=d.hostname+d.path;if(routes.has(key))fail(422,'DOMAIN_ROUTE','Domínio e caminho já estão vinculados.');routes.add(key);if(!ids.has(d.funnelId))fail(422,'DOMAIN_FUNNEL','O funil do domínio não existe.');}
}
async function mediaList(env){
 const [r,l]=await Promise.all([env.DB.prepare("SELECT * FROM media WHERE status='ready' AND purging_at IS NULL AND workspace_id=? AND object_key NOT LIKE 'builtin/%' ORDER BY created_at DESC").bind(workspaceId(env)).all(),env.DB.prepare('SELECT * FROM linked_media WHERE workspace_id=? ORDER BY created_at DESC').bind(workspaceId(env)).all()]);
 return [...r.results.map(m=>({id:m.id,name:m.name,kind:m.kind,src:'/media/'+m.id,poster:m.kind==='image'?'/media/'+m.id:null,duration:m.duration||0,demo:false,cloud:true,sizeBytes:m.size_bytes,mimeType:m.mime_type})),...l.results.map(m=>({id:m.id,name:m.name,kind:m.kind,src:m.src,poster:m.poster,duration:m.duration,start:m.video_start,end:m.video_end,external:true,cloud:false,demo:false}))];
}
async function mediaLibrary(env,state){const s=state||(await workspace(env)).state;return [...initialState().media.filter(m=>!(s.hiddenDemoIds||[]).includes(m.id)),...(await mediaList(env)).filter(m=>!(s.hiddenMediaIds||[]).includes(m.id))];}
async function saveWorkspace(req,env){const input=await bodyJSON(req);validateConfig(input.state);if(workspaceId(env)!=='main'&&input.state.domains.length)fail(403,'DOMAIN_APPROVAL','Domínios próprios precisam ser configurados pelo administrador da plataforma.');const row=await workspace(env);if(row.revision!==input.revision)fail(409,'REVISION_CONFLICT','Outra aba alterou o projeto. Recarregue antes de salvar.');input.state.events=[];input.state.media=(input.state.media||[]).filter(m=>m.demo||m.cloud||m.external);for(const f of input.state.funnels){const old=row.state.funnels.find(x=>x.id===f.id);f.published=old?.published||null;}
 const result=await env.DB.prepare('UPDATE '+workspaceTable(env)+' SET data=?,revision=revision+1,updated_at=unixepoch() WHERE id=? AND revision=?').bind(JSON.stringify(input.state),workspaceId(env),input.revision).run();if(result.meta.changes!==1)fail(409,'REVISION_CONFLICT','O projeto foi alterado em outra aba.');return json({revision:input.revision+1});}
export async function publish(req,env){const {funnelId,revision}=await bodyJSON(req,4096);const row=await workspace(env);if(row.revision!==revision)fail(409,'REVISION_CONFLICT','Salve as alterações antes de publicar.');const f=row.state.funnels.find(x=>x.id===funnelId);if(!f)fail(404,'NOT_FOUND','Funil não encontrado.');const allMedia=(await mediaLibrary(env,row.state)).map(m=>({...m,poster:row.state.media?.find(old=>old.id===m.id)?.poster||m.poster}));const documents=await buildPublicationDocuments(row.state,f);const check=validatePublication({state:row.state,funnel:f,media:allMedia,documents});const issues=[...validateGraph(f.graph,allMedia).filter(i=>!i.code.startsWith('CHECKOUT_')),...check.issues];if(issues.length)return json({ready:false,error:{code:'PUBLICATION_NOT_READY',message:'Revise as pendências antes de publicar.',issues},issues,warnings:check.warnings,effectiveProfile:check.effectiveProfile},422);
 const pubId=publicationId(env,f.id),slug=(env.account?.publicPrefix||'')+(f.slug||f.id);const existing=await env.DB.prepare('SELECT version FROM publications WHERE funnel_id=? AND workspace_id=?').bind(pubId,workspaceId(env)).first();const version=(existing?.version||0)+1;const product=row.state.products.find(p=>p.id===f.productId);const used=new Set(f.graph.nodes.map(n=>n.mediaId));const media=allMedia.filter(m=>used.has(m.id));const snapshot={...publicComplianceSnapshot(row.state,f,allMedia),id:f.id,name:f.name,slug,theme:f.theme||{},pixelId:f.pixelId||'',pixelEnabled:!!f.pixelEnabled,cookieBannerEnabled:f.cookieBannerEnabled!==false,defaultUTM:cleanUTM(f.defaultUTM),product:product?{name:product.name,image:product.image||''}:null,graph:structuredClone(f.graph),media,version};
 snapshot.noticeVersion=NOTICE_VERSION;
 snapshot.documentSet=publicationDocumentSet(documents,{workspaceId:workspaceId(env),funnelId:f.id,version});snapshot.documentSetId=snapshot.documentSet.documentSetId;
 const visualIds=new Set();for(const n of f.graph.nodes)for(const src of visualAssetSources(n))if(src.startsWith('/media/')){const id=src.slice(7),asset=allMedia.find(m=>m.id===id&&m.kind==='image');if(!asset)fail(422,'VISUAL_ASSET_MISSING','Uma imagem ou GIF da etapa não está mais disponível. Escolha o arquivo novamente.');visualIds.add(id);}
 f.published={version,graph:structuredClone(f.graph),at:new Date().toISOString(),slug,documentSetId:snapshot.documentSetId};
 const statements=[env.DB.prepare('UPDATE '+workspaceTable(env)+' SET revision=CASE WHEN revision=? THEN revision+1 ELSE 0 END,data=?,updated_at=unixepoch() WHERE id=?').bind(revision,JSON.stringify(row.state),workspaceId(env)),env.DB.prepare('INSERT INTO publications(funnel_id,slug,version,snapshot,workspace_id) VALUES(?,?,?,?,?) ON CONFLICT(funnel_id) DO UPDATE SET slug=excluded.slug,version=excluded.version,snapshot=excluded.snapshot,enabled=1,published_at=unixepoch()').bind(pubId,slug,version,JSON.stringify(snapshot),workspaceId(env))];
 statements.push(documentSetStatement(env.DB,snapshot.documentSet));
 statements.push(env.DB.prepare('DELETE FROM public_routes WHERE workspace_id=? AND publication_id=?').bind(workspaceId(env),pubId));
 for(const d of row.state.domains.filter(d=>d.funnelId===f.id))statements.push(env.DB.prepare('INSERT INTO public_routes(hostname,base_path,workspace_id,publication_id,enabled) VALUES(?,?,?,?,?)').bind(d.hostname,d.path,workspaceId(env),pubId,d.enabled===false?0:1));
 for(const m of media){if(m.cloud)statements.push(env.DB.prepare('UPDATE media SET is_public=1 WHERE id=? AND workspace_id=?').bind(m.id,workspaceId(env)));if(m.poster?.startsWith('/media/'))statements.push(env.DB.prepare('UPDATE media SET is_public=1 WHERE id=? AND workspace_id=?').bind(m.poster.split('/').pop(),workspaceId(env)));}
 if(snapshot.logo.startsWith('/media/'))statements.push(env.DB.prepare('UPDATE media SET is_public=1 WHERE id=? AND workspace_id=?').bind(snapshot.logo.slice(7),workspaceId(env)));
 for(const id of visualIds)statements.push(env.DB.prepare('UPDATE media SET is_public=1 WHERE id=? AND workspace_id=?').bind(id,workspaceId(env)));
 if(product?.image?.startsWith('/media/')&&!allMedia.some(m=>m.id===product.image.slice(7)&&m.kind==='image'))fail(422,'PRODUCT_IMAGE','Escolha uma imagem do seu espaço.');
 if(product?.image?.startsWith('/media/'))statements.push(env.DB.prepare('UPDATE media SET is_public=1 WHERE id=? AND workspace_id=?').bind(product.image.split('/').pop(),workspaceId(env)));
 try{await env.DB.batch(statements);}catch(e){if(String(e).includes('UNIQUE'))fail(409,'SLUG_EXISTS','Este endereço já está em uso por outro funil.');throw e;}return json({revision:revision+1,published:f.published,documentSetId:snapshot.documentSetId,url:'/f/'+slug});}
async function upload(req,env){
 if(!env.MEDIA)fail(503,'R2_NOT_READY','Ative o R2 para enviar arquivos.');
 const url=new URL(req.url),kind=url.searchParams.get('kind')||'video',name=(url.searchParams.get('name')||'Arquivo').slice(0,180),duration=Number(url.searchParams.get('duration')||0),mime=(req.headers.get('Content-Type')||'').split(';')[0];
 if(!['video','image'].includes(kind))fail(422,'MEDIA_KIND','Tipo de arquivo inválido.');
 if(kind==='video'&&(mime!=='video/mp4'||!Number.isFinite(duration)||duration<=0||duration>120))fail(422,'VIDEO_FORMAT','Use MP4 de até 2 minutos.');
 if(kind==='image'&&!['image/jpeg','image/png','image/webp','image/gif'].includes(mime))fail(422,'IMAGE_FORMAT','Use imagem JPG, PNG, WebP ou GIF.');
 const limit=kind==='video'?50*1024*1024:5*1024*1024,size=Number(req.headers.get('Content-Length'));
 if(!Number.isSafeInteger(size)||size<=0||size>limit)fail(413,'FILE_SIZE',kind==='video'?'Use um vídeo de até 50 MB.':'Use uma imagem ou GIF de até 5 MB.');
 const id=uuid(),asset=await storeMedia(env,{id,key:'uploads/'+id,kind,name,mime,size,duration},req.body);return json(asset,201);
}
async function installDemo(env){
 if(!env.MEDIA)fail(503,'R2_NOT_READY','Ative o R2 para importar os exemplos.');
 for(const [name,source,mime,duration] of [['presenter.mp4','https://assets.mixkit.co/videos/42323/42323-360.mp4','video/mp4',16],['presenter.jpg','https://assets.mixkit.co/videos/42323/42323-thumb-360-0.jpg','image/jpeg',0]]){
  const key='builtin/'+name;if(await env.MEDIA.head(key))continue;
  const response=await fetch(source),size=Number(response.headers.get('Content-Length'));if(!response.ok||!Number.isSafeInteger(size)||size<=0||size>50*1024*1024)fail(503,'DEMO_IMPORT','Não foi possível importar o vídeo demonstrativo.');
  await storeMedia(env,{id:'builtin-'+name.replace('.','-'),key,kind:duration?'video':'image',name,mime,size,duration,isPublic:true},response.body);
 }return json({ok:true,storage:await storageStatus(env)});
}
async function serveMedia(req,env,id){if(!env.MEDIA)fail(503,'R2_NOT_READY','Armazenamento indisponível.');const m=await env.DB.prepare("SELECT * FROM media WHERE id=? AND status='ready' AND purging_at IS NULL").bind(id).first();if(!m)fail(404,'NOT_FOUND','Mídia não encontrada.');if(!m.is_public){const account=await sessionAccount(req,env);if(!account||account.workspaceId!==m.workspace_id)fail(404,'NOT_FOUND','Mídia não encontrada.');}const obj=await env.MEDIA.get(m.object_key,req.headers.has('Range')?{range:req.headers}:undefined);if(!obj)fail(404,'NOT_FOUND','Arquivo não encontrado.');const headers=new Headers({'Content-Type':m.mime_type,'X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes','ETag':obj.httpEtag,'Cache-Control':m.is_public?'public,max-age=86400,immutable':'private,no-store'});let status=200;if(req.headers.has('Range')&&obj.range){const {offset,length}=obj.range;headers.set('Content-Range',`bytes ${offset}-${offset+length-1}/${obj.size}`);headers.set('Content-Length',String(length));status=206;}else headers.set('Content-Length',String(obj.size));return new Response(req.method==='HEAD'?null:obj.body,{status,headers});}
async function publication(req,env){const url=new URL(req.url),path=url.searchParams.get('path')||'/';const route=await resolvePublicRoute(url.hostname,path,{db:env.DB});if(!route||route.type!=='funnel')fail(404,'NOT_PUBLISHED','Nenhum funil publicado neste endereço.');return route.publication;}
async function visitor(req,env){const token=req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];if(!token)fail(401,'SESSION_REQUIRED','Sessão inválida.');const s=await env.DB.prepare('SELECT * FROM visitor_sessions WHERE token_hash=? AND expires_at>?').bind(await hash(token),now()).first();if(!s)fail(410,'SESSION_EXPIRED','Reinicie a conversa.');return s;}
const htmlHeaders={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','Referrer-Policy':'strict-origin-when-cross-origin','X-Content-Type-Options':'nosniff'};
function missingPage(req,path){
 const funnel=path.startsWith('/f/'),title=funnel?'Este funil não está disponível':'Página não encontrada';
 const body='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>'+title+' · yshorts</title><link rel="stylesheet" href="/style.css"></head><body><main class="missing-page"><section class="missing-card"><img src="/assets/favicon.svg" alt="yshorts" width="42" height="42"><p class="missing-code">404</p><h1>'+title+'</h1><p>'+(funnel?'Confira o endereço que você recebeu ou peça um novo link a quem compartilhou este funil.':'Confira o endereço ou volte para a página inicial.')+'</p>'+(!funnel?'<a class="btn primary" href="/">Ir para o início</a>':'')+'</section></main></body></html>';
 return new Response(req.method==='HEAD'?null:body,{status:404,headers:htmlHeaders});
}
async function handle(req,env){const url=new URL(req.url),p=url.pathname;
 if(p==='/healthz')return json({service:'yshorts',status:'ok',database:!!env.DB,storage:!!env.MEDIA});
 if(p==='/assets/login-dog-training.webp'&&(req.method==='GET'||req.method==='HEAD')){
  const headers={'Content-Type':'image/webp','Cache-Control':'public,max-age=86400','X-Content-Type-Options':'nosniff'};
  return new Response(req.method==='HEAD'?null:Uint8Array.from(atob(LOGIN_DEMO_PHOTO),char=>char.charCodeAt(0)),{headers});
 }
 if(!['GET','HEAD'].includes(req.method))originGuard(req);
 if(p==='/api/auth/email/request'&&req.method==='POST'){
  const {email}=await bodyJSON(req,4096);
  const result=await requestEmailLogin({db:env.DB,email,ip:req.headers.get('CF-Connecting-IP')||'unknown',origin:url.origin,apiKey:env.RESEND_API_KEY,secret:env.AUTH_OTP_SECRET,from:env.RESEND_FROM||'yshorts <onboarding@resend.dev>'});
  return json({challengeId:result.challengeId,expiresAt:result.expiresAt,resendAfter:result.resendAfter,message:'Se o e-mail estiver autorizado, você receberá um código de acesso.'},200,{'Set-Cookie':`ys_login_challenge=${result.browserToken}; HttpOnly; Secure; SameSite=Strict; Path=/api/auth/email; Max-Age=600`});
 }
 if(p==='/api/auth/email/verify'&&req.method==='POST'){
  const {challengeId,code}=await bodyJSON(req,4096);
  const browserToken=req.headers.get('Cookie')?.match(/(?:^|;\s*)ys_login_challenge=([a-f0-9]{64})(?:;|$)/)?.[1];
  const result=await verifyEmailLogin({db:env.DB,challengeId,code,browserToken,origin:url.origin,secret:env.AUTH_OTP_SECRET});
  const headers=new Headers({'Cache-Control':'no-store'});headers.append('Set-Cookie',`ys_session=${result.sessionToken}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200`);headers.append('Set-Cookie','ys_login_challenge=; HttpOnly; Secure; SameSite=Strict; Path=/api/auth/email; Max-Age=0');
  return Response.json({ok:true,verified:true},{headers});
 }
 if(['/api/login','/api/auth/login'].includes(p)&&req.method==='POST'){
  const data=await bodyJSON(req,4096);const result=await passwordLogin({db:env.DB,email:data.email,password:data.password,ip:req.headers.get('CF-Connecting-IP')||'unknown',secret:env.AUTH_OTP_SECRET});return json({ok:true},200,{'Set-Cookie':`ys_session=${result.sessionToken}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200`});
 }
 if(['/api/auth/register','/api/auth/register/resend','/api/auth/register/verify'].includes(p)&&req.method==='POST'){
  const data=await bodyJSON(req,4096),browserToken=req.headers.get('Cookie')?.match(/(?:^|;\s*)ys_signup=([a-f0-9]{64})(?:;|$)/)?.[1];
  const args={db:env.DB,email:data.email,password:data.password,challengeId:data.challengeId,code:data.code,browserToken,ip:req.headers.get('CF-Connecting-IP')||'unknown',origin:url.origin,secret:env.AUTH_OTP_SECRET,apiKey:env.RESEND_API_KEY,from:env.RESEND_FROM||'yshorts <onboarding@resend.dev>'};
  if(p.endsWith('/verify')){const r=await verifyRegistration(args);const headers=new Headers({'Cache-Control':'no-store'});headers.append('Set-Cookie',`ys_session=${r.sessionToken}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200`);headers.append('Set-Cookie','ys_signup=; HttpOnly; Secure; SameSite=Strict; Path=/api/auth/register; Max-Age=0');return Response.json({ok:true},{headers});}
  const r=await (p.endsWith('/resend')?resendRegistration(args):registerAccount(args));return json({challengeId:r.challengeId,expiresAt:r.expiresAt,resendAfter:r.resendAfter,email:r.email},200,{'Set-Cookie':`ys_signup=${r.browserToken}; HttpOnly; Secure; SameSite=Strict; Path=/api/auth/register; Max-Age=600`});
 }
 if(p==='/api/logout'&&req.method==='POST'){const token=cookie(req);if(token)await env.DB.prepare('DELETE FROM admin_sessions WHERE token_hash=?').bind(await hash(token)).run();return json({ok:true},200,{'Set-Cookie':'ys_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'});}
 if(p.startsWith('/api/admin/')){const account=await admin(req,env);env={...env,workspaceId:account.workspaceId,account};
  if(p==='/api/admin/workspace'&&req.method==='GET'){const row=await workspace(env);const library=await mediaLibrary(env,row.state);row.state.media=[...library.filter(m=>!m.kind||['video','image'].includes(m.kind)).map(m=>({...m,poster:row.state.media?.find(old=>old.id===m.id)?.poster||m.poster})),...(row.state.pendingMedia||[]).filter(m=>m.kind==='video'&&!library.some(real=>real.id===m.id))];const visits=await env.DB.prepare('SELECT * FROM domain_visits').all();for(const d of row.state.domains)d.lastSeen=visits.results.find(x=>x.hostname===d.hostname)?.last_seen||null;return json({...row,account,storageReady:!!env.MEDIA,storage:await storageStatus(env)});}
  if(p==='/api/admin/compliance/check'&&req.method==='POST')return complianceCheck(req,env);
  if(p==='/api/admin/workspace'&&req.method==='PUT')return saveWorkspace(req,env);
  if(p==='/api/admin/import/preview'&&req.method==='POST'){const data=await bodyJSON(req);return json(await previewFunnelImport(env,{manifest:data?.manifest,files:data?.files},{mediaLibrary}));}
  if(p==='/api/admin/import'&&req.method==='POST'){const data=await bodyJSON(req);return json(await commitFunnelImport(env,{manifest:data?.manifest,requestId:data?.requestId},{workspace,mediaLibrary,validateConfig}),201);}
  if(p==='/api/admin/products/trash'&&req.method==='GET')return json(await listDeletedProducts(env));
  if((p==='/api/admin/products/delete'||p==='/api/admin/products/restore')&&req.method==='POST'){const data=await bodyJSON(req,4096);return json(await (p.endsWith('/delete')?deleteProduct:restoreProduct)(env,{productId:data?.productId,revision:data?.revision},{workspace,validateConfig}));}
  if(p==='/api/admin/funnels/trash'&&req.method==='GET')return json(await listDeletedFunnels(env));
  if((p==='/api/admin/funnels/delete'||p==='/api/admin/funnels/restore')&&req.method==='POST'){const data=await bodyJSON(req,4096);return json(await (p.endsWith('/delete')?deleteFunnel:restoreFunnel)(env,{funnelId:data?.funnelId,revision:data?.revision},{workspace,validateConfig}));}
  if(p==='/api/admin/storage'&&req.method==='GET')return json(await storageStatus(env));
  if(p==='/api/admin/media/trash'&&req.method==='GET'){
   const {state}=await workspace(env),ids=JSON.stringify(state.hiddenMediaIds||[]),scope=workspaceId(env);
   const result=await env.DB.prepare(`SELECT id,name,delete_after FROM media
    WHERE workspace_id=?1 AND kind='video' AND status='ready' AND purging_at IS NULL AND id IN (SELECT value FROM json_each(?2))
    UNION ALL SELECT id,name,NULL FROM linked_media
    WHERE workspace_id=?1 AND kind='video' AND id IN (SELECT value FROM json_each(?2))
    ORDER BY delete_after,id`).bind(scope,ids).all();
   return json({items:result.results});
  }
  if(p==='/api/admin/publish'&&req.method==='POST')return publish(req,env);
  if(p==='/api/admin/upload'&&req.method==='POST')return upload(req,env);
  if(p==='/api/admin/install-demo'&&req.method==='POST'){if(account.role!=='owner')fail(403,'OWNER_REQUIRED','Esta configuração é gerenciada pelo administrador da plataforma.');return installDemo(env);}
  if(p==='/api/admin/metrics/dashboard'&&req.method==='GET'){
   const funnelId=url.searchParams.get('funnelId'),funnel=(await workspace(env)).state.funnels.find(f=>f.id===funnelId);
   if(!funnel)fail(404,'FUNNEL_NOT_FOUND','Funil não encontrado neste espaço.');
   const number=(key,fallback)=>{const value=url.searchParams.get(key);if(value===null)return fallback;if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value)))fail(422,'PERIOD','Período ou página inválidos.');return Number(value);};
   const from=number('from',0),to=number('to',null),page=number('page',0),internal=url.searchParams.get('internal')==='1';
   if((to!==null&&to<=from)||page>1000000)fail(422,'PERIOD','Período ou página inválidos.');
   const base=`SELECT e.* FROM events e JOIN visitor_sessions s ON s.id=e.session_id WHERE s.workspace_id=? AND e.funnel_id=? AND e.received_at>=?${to!==null?' AND e.received_at<?':''}`;
   const args=[workspaceId(env),funnelId,from,...(to!==null?[to]:[])];
   const filtered=base+(internal?'':" AND COALESCE(json_extract(e.utm,'$.internal'),0)<>1");
   const query=async(sql,extra=[]) => (await env.DB.prepare(sql).bind(...args,...extra).all()).results;
   const cte='WITH filtered AS ('+filtered+') ';
   const items=await query(cte+'SELECT funnel_id,step_id,type,count(*) AS count,count(DISTINCT session_id) AS sessions FROM filtered GROUP BY funnel_id,step_id,type');
   const excluded=await query('WITH scoped AS ('+base+") SELECT count(DISTINCT CASE WHEN type='funnel_view' THEN session_id END) AS visits FROM scoped WHERE COALESCE(json_extract(utm,'$.internal'),0)=1");
   const startId=funnel.graph.startId;
   const totals=await query(cte+` , flags AS (SELECT session_id,max(type='funnel_view') AS entry,max(type='step_view' AND step_id<>?) AS progressed,max(type='step_view' AND step_id IN (SELECT value FROM json_each(?))) AS offered,max(type='checkout_click') AS clicks,sum(type='checkout_click') AS clickEvents FROM filtered GROUP BY session_id) SELECT COALESCE(sum(entry),0) AS entry,COALESCE(sum(progressed),0) AS progressed,COALESCE(sum(offered),0) AS offered,COALESCE(sum(clicks AND entry),0) AS clicks,COALESCE(sum(clicks AND progressed),0) AS progressedClicks,COALESCE(sum(clicks AND offered),0) AS offeredClicks,COALESCE(sum(clickEvents),0) AS clickEvents FROM flags`,[startId,JSON.stringify(funnel.graph.nodes.filter(n=>n.kind==='offer'||n.checkoutUrl).map(n=>n.id))]);
   const daily=await query(cte+`SELECT date(received_at-10800,'unixepoch') AS day,count(DISTINCT CASE WHEN type='funnel_view' THEN session_id END) AS entry,count(DISTINCT CASE WHEN type='step_view' AND step_id<>? THEN session_id END) AS progressed,count(DISTINCT CASE WHEN type='checkout_click' THEN session_id END) AS clicks FROM filtered GROUP BY day ORDER BY day`,[startId]);
   const edges=JSON.stringify(funnel.graph.nodes.flatMap(n=>(n.choices||[]).filter(c=>funnel.graph.nodes.some(x=>x.id===c.target)).map(c=>({parent:n.id,child:c.target}))));
   const transitions=await query(cte+`SELECT a.step_id AS parent,b.step_id AS child,count(DISTINCT a.session_id) AS sessions FROM filtered a JOIN json_each(?) edge ON json_extract(edge.value,'$.parent')=a.step_id JOIN filtered b ON a.session_id=b.session_id AND b.received_at>=a.received_at AND json_extract(edge.value,'$.child')=b.step_id WHERE a.type='step_view' AND b.type='step_view' GROUP BY a.step_id,b.step_id`,[edges]);
   const continuations=await query(cte+`SELECT a.step_id AS parent,count(DISTINCT a.session_id) AS sessions FROM filtered a JOIN filtered b ON a.session_id=b.session_id AND b.received_at>=a.received_at JOIN json_each(?) edge ON json_extract(edge.value,'$.parent')=a.step_id AND json_extract(edge.value,'$.child')=b.step_id WHERE a.type='step_view' AND b.type='step_view' GROUP BY a.step_id`,[edges]);
   const offerConversions=await query(cte+` , per_offer AS (SELECT step_id,session_id,max(type='step_view') AS viewed,max(type='checkout_click') AS clicked,max(EXISTS(SELECT 1 FROM filtered entry WHERE entry.session_id=filtered.session_id AND entry.type='funnel_view')) AS entered FROM filtered WHERE type IN ('step_view','checkout_click') GROUP BY step_id,session_id) SELECT step_id,sum(viewed AND clicked) AS viewedClicks,sum(entered AND clicked) AS entryClicks FROM per_offer GROUP BY step_id`);
   const sources=await query(cte+`SELECT json_extract(utm,'$.utm_source') AS source,json_extract(utm,'$.utm_medium') AS medium,json_extract(utm,'$.utm_campaign') AS campaign,json_extract(utm,'$.utm_content') AS content,json_extract(utm,'$.utm_term') AS term,count(DISTINCT session_id) AS sessions FROM filtered WHERE type IN ('session_started','choice_selected','checkout_attempt') AND (json_extract(utm,'$.utm_source') IS NOT NULL OR json_extract(utm,'$.utm_medium') IS NOT NULL OR json_extract(utm,'$.utm_campaign') IS NOT NULL OR json_extract(utm,'$.utm_content') IS NOT NULL OR json_extract(utm,'$.utm_term') IS NOT NULL) GROUP BY source,medium,campaign,content,term ORDER BY sessions DESC`);
   // History up to each click is intentionally independent of the selected date range.
   // Scope remains the same workspace/funnel and internal filter throughout.
   const history=`FROM events h JOIN visitor_sessions hs ON hs.id=h.session_id WHERE hs.workspace_id=s.workspace_id AND h.funnel_id=e.funnel_id AND h.session_id=e.session_id AND h.received_at<=e.received_at${internal?'':" AND COALESCE(json_extract(h.utm,'$.internal'),0)<>1"}`;
   const clicks=await query(`WITH filtered AS (${filtered}) SELECT e.id,e.step_id,e.received_at,(SELECT min(h.received_at) ${history} AND h.type='funnel_view') AS entered_at,(SELECT count(DISTINCT h.step_id) ${history} AND h.type='step_view') AS steps,(SELECT json_group_array(step_id) FROM (SELECT h.step_id ${history} AND h.type='step_view' ORDER BY h.received_at,h.id)) AS path FROM filtered e JOIN visitor_sessions s ON s.id=e.session_id WHERE e.type='checkout_click' ORDER BY e.received_at DESC,e.id DESC LIMIT 50 OFFSET ?`,[page*50]);
   return json({items,excludedInternal:excluded[0]?.visits||0,totals:totals[0]||{},daily,transitions,continuations,offerConversions,sources,clicks,page,from,to});
  }
  if(p==='/api/admin/metrics'&&req.method==='GET'){const funnelId=url.searchParams.get('funnelId');if(funnelId&&!(await workspace(env)).state.funnels.some(f=>f.id===funnelId))fail(404,'FUNNEL_NOT_FOUND','Funil não encontrado neste espaço.');const from=url.searchParams.get('from');if(from!==null&&(!/^\d+$/.test(from)||!Number.isSafeInteger(Number(from))))fail(422,'FROM','Período inválido.');const sql='SELECT e.funnel_id,e.step_id,e.type,count(*) AS count,count(DISTINCT e.session_id) AS sessions FROM events e JOIN visitor_sessions s ON s.id=e.session_id WHERE s.workspace_id=? AND COALESCE(json_extract(e.utm,\'$.internal\'),0)<>1'+(funnelId?' AND e.funnel_id=?':'')+(from!==null?' AND e.received_at>=?':'')+' GROUP BY e.funnel_id,e.step_id,e.type LIMIT 2000';const r=await env.DB.prepare(sql).bind(workspaceId(env),...(funnelId?[funnelId]:[]),...(from!==null?[Number(from)]:[])).all();return json({items:r.results});}
  fail(404,'NOT_FOUND','Rota administrativa não encontrada.');
 }
 if(p.startsWith('/media/')&&['GET','HEAD'].includes(req.method))return serveMedia(req,env,p.slice(7));
 if(p==='/api/public/consent'&&['GET','POST'].includes(req.method)){const input=req.method==='POST'?await bodyJSON(req,4096):{path:url.searchParams.get('path')};if(typeof input.path!=='string'||input.path.length>512||!input.path.startsWith('/')||input.path.startsWith('//'))fail(422,'PATH','Caminho inválido.');const route=await resolvePublicRoute(url.hostname,input.path,{db:env.DB});if(!route||route.type==='platform')fail(404,'NOT_PUBLISHED','Funil não encontrado.');if(req.method==='POST'){const abuseKey='consent:'+await hash((env.AUTH_OTP_SECRET||'')+':'+url.hostname+':'+(req.headers.get('CF-Connecting-IP')||'unknown')+':'+Math.floor(now()/86400));const limit=await env.DB.prepare('INSERT INTO login_attempts(ip_hash,window_start,attempts) VALUES(?,?,1) ON CONFLICT(ip_hash) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts').bind(abuseKey,now(),now()-60,now()-60).first();if(limit?.attempts>120)fail(429,'CONSENT_LIMIT','Aguarde para tentar novamente.');return recordConsent(req,route,env.DB,input);}return json((await consentContext(req,route,env.DB)).data);}
 if(p==='/api/public/resolve'&&req.method==='GET'){const pub=await publication(req,env);return json({snapshot:JSON.parse(pub.snapshot)});}
 if(p==='/api/public/sessions'&&req.method==='POST'){
  const data=await bodyJSON(req,4096),fake=new URL(req.url);
  fake.searchParams.set('path',data.path||'/');
  const lookup=new Request(fake,{headers:req.headers}),id=uuid(),token=random(),tokenHash=await hash(token);
  for(let attempt=0;attempt<2;attempt++){
   const pub=await publication(lookup,env),snapshot=JSON.parse(pub.snapshot);
   // A publication may change while a visitor is opening it. Register only a still-enabled version.
   const result=await env.DB.prepare('INSERT INTO visitor_sessions(id,funnel_id,version,snapshot,token_hash,expires_at,workspace_id) SELECT ?,?,version,snapshot,?,?,workspace_id FROM publications WHERE funnel_id=? AND version=? AND enabled=1').bind(id,snapshot.id,tokenHash,now()+86400,pub.funnel_id,pub.version).run();
   if(result.meta.changes===1)return json({sessionId:id,token,snapshot},201);
  }
  fail(409,'PUBLICATION_CHANGED','O funil acabou de ser atualizado. Recarregue a página para continuar.');
 }
 if(p==='/api/public/events'&&req.method==='POST'){const s=await visitor(req,env),input=await bodyJSON(req,16384);if(!Array.isArray(input.events)||input.events.length>25)fail(422,'EVENTS','Lote inválido.');const snap=JSON.parse(s.snapshot);const route=await resolvePublicRoute(url.hostname,input.path||'',{db:env.DB});const authorization=route&&route.workspaceId===s.workspace_id&&route.snapshot.id===s.funnel_id&&route.snapshot.version===s.version?(await consentContext(req,route,env.DB)).data:null;const stmts=[];for(const e of input.events){const basic=['funnel_view','step_view','checkout_click'].includes(e.type);if(!basic&&e.type!=='session_started'&&!authorization?.categories.analytics)fail(403,'CONSENT_REQUIRED','Autorize estatísticas para enviar métricas opcionais.');if(!/^[a-zA-Z0-9-]{1,80}$/.test(e.id)||!['funnel_view','step_view','checkout_click','session_started','video_started','video_completed','choice_selected','offer_shown','checkout_attempt'].includes(e.type)||!snap.graph.nodes.some(n=>n.id===e.nodeId)&&!['session_started','funnel_view'].includes(e.type))fail(422,'EVENT','Evento inválido.');stmts.push(env.DB.prepare('INSERT OR IGNORE INTO events(id,session_id,funnel_id,step_id,type,utm) VALUES(?,?,?,?,?,?)').bind(e.id,s.id,s.funnel_id,['session_started','funnel_view'].includes(e.type)?null:e.nodeId||null,e.type,JSON.stringify(basic?(input.internal===true?{internal:true}:{}):e.type==='session_started'?{}:cleanUTM(e.utm))));}if(stmts.length)await env.DB.batch(stmts);return json({ok:true});}
 if(p.startsWith('/api/'))fail(404,'NOT_FOUND','Rota não encontrada.');
 if(p==='/funil-modelo.json'&&req.method==='GET')return json(exampleFunnelManifest(),200,{'Content-Disposition':'attachment; filename="yshorts-funil-modelo.json"','X-Content-Type-Options':'nosniff'});
 const textAssets={'/consent.js':[CONSENT_SOURCE,'text/javascript'],'/legal-pages.js':[LEGAL_SOURCE,'text/javascript'],'/compliance.js':[COMPLIANCE_SOURCE,'text/javascript'],'/stage-video.js':[STAGE_VIDEO_SOURCE,'text/javascript'],'/preview-controls.js':[PREVIEW_CONTROLS_SOURCE,'text/javascript'],'/product-actions.js':[PRODUCT_ACTIONS_SOURCE,'text/javascript'],'/checkout.js':[CHECKOUT_SOURCE,'text/javascript'],'/quiz-playback.js':[QUIZ_PLAYBACK_SOURCE,'text/javascript'],'/video-covers.js':[VIDEO_COVERS_SOURCE,'text/javascript'],'/funnel-actions.js':[FUNNEL_ACTIONS_SOURCE,'text/javascript'],'/funnel-results.js':[FUNNEL_RESULTS_SOURCE,'text/javascript'],'/results-dashboard.js':[RESULTS_DASHBOARD_SOURCE,'text/javascript'],'/video-batch.js':[VIDEO_BATCH_SOURCE,'text/javascript'],'/media-drafts.js':[MEDIA_DRAFTS_SOURCE,'text/javascript'],'/funnel-import.js':[IMPORT_SOURCE,'text/javascript'],'/import-ui.js':[IMPORT_UI_SOURCE,'text/javascript'],'/funnel-schema.json':[IMPORT_SCHEMA,'application/json'],'/account-access.js':[ACCOUNT_ACCESS_SOURCE,'text/javascript'],'/visuals.js':[VISUAL_SOURCE,'text/javascript'],'/visual-editor.js':[VISUAL_EDITOR_SOURCE,'text/javascript'],'/visual-engine.css':[VISUAL_CSS,'text/css'],'/app.js':[APP,'text/javascript'],'/model.js':[MODEL_SOURCE,'text/javascript'],'/style.css':[CSS,'text/css'],'/favicon.svg':[ICON,'image/svg+xml'],'/assets/favicon.svg':[ICON,'image/svg+xml']};if(textAssets[p]){if(!textAssetETags.has(p))textAssetETags.set(p,hash(textAssets[p][0]).then(value=>'"'+value.slice(0,32)+'"'));const etag=await textAssetETags.get(p),headers={'Content-Type':textAssets[p][1]+'; charset=utf-8','Cache-Control':'no-cache','ETag':etag};const matches=req.headers.get('If-None-Match')?.split(',').some(value=>value.trim()==='*'||value.trim().replace(/^W\//,'')===etag);return new Response(matches||req.method==='HEAD'?null:textAssets[p][0],{status:matches?304:200,headers});}
 if(p.startsWith('/assets/')){if(env.MEDIA){const o=await env.MEDIA.get('builtin/'+p.slice(8),req.headers.has('Range')?{range:req.headers}:undefined);if(o){const h=new Headers({'Content-Type':p.endsWith('.mp4')?'video/mp4':'image/jpeg','Accept-Ranges':'bytes','Cache-Control':'public,max-age=86400'});if(req.headers.has('Range')&&o.range){h.set('Content-Range',`bytes ${o.range.offset}-${o.range.offset+o.range.length-1}/${o.size}`);h.set('Content-Length',String(o.range.length));}return new Response(o.body,{status:req.headers.has('Range')&&o.range?206:200,headers:h});}}const remote={ '/assets/presenter.mp4':'https://assets.mixkit.co/videos/42323/42323-360.mp4','/assets/presenter.jpg':'https://assets.mixkit.co/videos/42323/42323-thumb-360-0.jpg'}[p];if(remote){const headers={};if(req.headers.has('Range'))headers.Range=req.headers.get('Range');const r=await fetch(remote,{headers});return new Response(r.body,{status:r.status,headers:{'Content-Type':p.endsWith('.mp4')?'video/mp4':'image/jpeg',...(r.headers.has('Content-Range')?{'Content-Range':r.headers.get('Content-Range')}:{}),'Accept-Ranges':'bytes','Cache-Control':'public,max-age=86400'}});}fail(404,'NOT_FOUND','Mídia demonstrativa indisponível.');}
 let publicMode=false;
 if(!['/admin','/admin/','/login','/cadastro'].includes(p)){
  const route=await resolvePublicRoute(url.hostname,p,{db:env.DB});
  if(route){if(!['GET','HEAD'].includes(req.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});const html=route.type==='platform'?renderPlatformPrivacy():route.type==='document'?renderLegalHTML(route.snapshot,route):renderPublicFunnelHTML(route.snapshot,route);if(!html)return missingPage(req,p);return new Response(req.method==='HEAD'?null:html,{headers:htmlHeaders});}
  if(p!=='/'||!['yshorts.site','www.yshorts.site'].includes(url.hostname))return missingPage(req,p);
 }

 const html=HTML.replaceAll('href="./','href="/').replaceAll('src="./','src="/').replace('<script type="module"',`<script>window.__YSHORTS__=${JSON.stringify({mode:publicMode?'public':'admin'})}</script><script type="module"`);return new Response(req.method==='HEAD'?null:html,{headers:htmlHeaders});
}
export default {async scheduled(event,env){if(event.cron==="17 * * * *"){await purgeRemovedVideos(env);return;}await purgeExpiredReceipts(env.DB);await env.DB.prepare("DELETE FROM login_attempts WHERE ip_hash LIKE 'consent:%' AND window_start<unixepoch()-86400").run();},async fetch(req,env){try{return await handle(req,env);}catch(e){const status=e.status||500;console.error(JSON.stringify({requestId:uuid(),code:e.code||'INTERNAL',status}));return json({error:{code:e.code||'INTERNAL',message:e.status?e.message:'Não foi possível concluir. Tente novamente.',...(e.code==='IMPORT_INVALID'&&Array.isArray(e.issues)?{issues:e.issues}:{})}},status);}}};
export async function complianceCheck(req,env){const {funnelId,revision}=await bodyJSON(req,4096);const row=await workspace(env);if(row.revision!==revision)fail(409,'REVISION_CONFLICT','Salve as alterações antes de verificar.');const funnel=row.state.funnels.find(f=>f.id===funnelId);if(!funnel)fail(404,'NOT_FOUND','Funil não encontrado.');const media=await mediaLibrary(env,row.state),documents=await buildPublicationDocuments(row.state,funnel);const check=validatePublication({state:row.state,funnel,media,documents});check.issues=[...validateGraph(funnel.graph,media).filter(i=>!i.code.startsWith('CHECKOUT_')),...check.issues];check.ready=check.issues.length===0;return json(check);}
