import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createConsent,googleDefaults,disabledAdapters} from '../consent.js';
import {consentContext,recordConsent,NOTICE_VERSION,CONSENT_TTL,purgeExpiredReceipts} from '../consent-server.js';
import {digest} from '../legal-pages.js';
import './loader.mjs';
const {default:worker}=await import('../worker.js');
const empty={state:'unknown',categories:{necessary:true,analytics:false,marketing:false},noticeVersion:NOTICE_VERSION,documentSetId:'docs',expiresAt:0,urls:{privacy:'/f/quiz/privacidade'}};
function controller(){let time=100,fail=false;const calls=[];const c=createConsent({path:'/f/quiz',clock:()=>time,request:async(method,input)=>{calls.push({method,input});if(fail)throw Error('offline');if(method==='GET')return {...empty};const {action}=input;return {...empty,state:action==='accept'?'accepted':action==='customize'?'customized':'rejected',expiresAt:200,categories:{necessary:true,analytics:action==='accept'||action==='customize'&&input.categories.analytics,marketing:action==='accept'||action==='customize'&&input.categories.marketing}};}});return {c,calls,expire(){time=201;},offline(){fail=true;}};}
test('primeiro acesso sem tags, categorias opcionais desligadas e Google/Taboola inativos',async()=>{const {c}=controller();assert.equal(c.canTrack('meta'),false);await c.refresh();assert.equal(c.canTrack('analytics'),false);assert.deepEqual(Object.values(googleDefaults),Array(4).fill('denied'));assert.equal(disabledAdapters.taboola.enabled,false);assert.equal(disabledAdapters.google.enabled,false);});
for(const [action,categories,expected] of [['reject',{analytics:false,marketing:false},[false,false]],['customize',{analytics:true,marketing:false},[true,false]],['accept',{analytics:true,marketing:true},[true,true]]])test('escolha '+action,async()=>{const {c,calls}=controller();await c.refresh();await c.choose(action,categories);assert.deepEqual([c.canTrack('analytics'),c.canTrack('meta')],expected);assert.equal(calls[1].input.documentSetId,'docs');});
test('revogação bloqueia imediatamente, antes da API; falha nunca reativa',async()=>{const {c,offline}=controller();await c.refresh();await c.choose('accept',{});assert.equal(c.canTrack('meta'),true);offline();const p=c.choose('withdraw',{analytics:false,marketing:false});assert.equal(c.canTrack('meta'),false);assert.equal(await p,false);assert.equal(c.canTrack('analytics'),false);});
test('expiração bloqueia todos os eventos opcionais',async()=>{const {c,expire}=controller();await c.refresh();await c.choose('accept',{});expire();assert.equal(c.canTrack('meta'),false);assert.equal(c.canTrack('analytics'),false);});
test('falha de API mantém marketing bloqueado sem depender do player',async()=>{const {c,offline}=controller();offline();await c.refresh();assert.equal(await c.choose('accept',{analytics:true,marketing:true}),false);assert.equal(c.canTrack('meta'),false);});
function fixture(){const rows=[],batches=[],snapshot={id:'quiz',version:1,documentSetId:'docs',graph:{nodes:[{id:'start'}]}};const route={workspaceId:'main',snapshot,hostname:'yshorts.site',basePath:'/f/quiz'};const pub={workspace_id:'main',version:1,funnel_id:'quiz',snapshot:JSON.stringify(snapshot)};const session={id:'session',workspace_id:'main',funnel_id:'quiz',version:1,snapshot:JSON.stringify(snapshot)};const db={prepare(sql){return {args:[],bind(...args){this.args=args;return this;},async first(){if(sql.includes('login_attempts'))return {attempts:1};if(sql.includes('count(*)'))return {total:rows.length};if(sql.includes('FROM consent_receipts'))return rows.filter(r=>r.workspace_id===this.args[0]&&r.funnel_id===this.args[1]&&r.subject_token_hash===this.args[2]&&r.hostname===this.args[3]).at(-1)||null;if(sql.includes('FROM publications'))return pub;if(sql.includes('visitor_sessions'))return session;return null;},async run(){if(sql.includes('INSERT INTO consent_receipts')){const keys=['id','workspace_id','funnel_id','publication_version','document_set_id','notice_version','subject_token_hash','hostname','action','analytics','marketing','previous_receipt_id','expires_at'];rows.push({...Object.fromEntries(keys.map((k,i)=>[k,this.args[i]])),created_at:Math.floor(Date.now()/1000)});}return {meta:{changes:1}};}};},async batch(stmts){batches.push(stmts);return [];}};return {db,route,rows,batches,snapshot};}
const req=(cookie='')=>new Request('https://yshorts.site/api/public/consent',{headers:{Cookie:cookie}});
const input=(action='accept')=>({noticeVersion:NOTICE_VERSION,documentSetId:'docs',action,categories:{analytics:true,marketing:true}});
test('recibo só guarda hash; cookie próprio seguro; recuperação, isolamento e expiração',async()=>{const {db,route,rows}=fixture();const response=await recordConsent(req(),route,db,input());const cookie=response.headers.get('Set-Cookie');assert.match(cookie,/Secure; HttpOnly; SameSite=Lax; Path=\/; Max-Age=15552000/);assert.doesNotMatch(cookie,/Domain=/);const pair=cookie.split(';')[0],token=pair.split('=')[1];assert.equal(rows[0].subject_token_hash,await digest(token));assert.ok(!JSON.stringify(rows).includes(token));assert.deepEqual((await consentContext(req(pair),route,db)).data.categories,{necessary:true,analytics:true,marketing:true});assert.equal((await consentContext(req(pair),{...route,hostname:'outro.test'},db)).data.state,'unknown');rows[0].expires_at=1;assert.equal((await consentContext(req(pair),route,db)).data.state,'unknown');assert.equal(CONSENT_TTL,180*86400);});
test('mudanças criam recibos imutáveis ligados ao anterior e revogação persiste',async()=>{const {db,route,rows}=fixture();const cookie=(await recordConsent(req(),route,db,input())).headers.get('Set-Cookie').split(';')[0];await recordConsent(req(cookie),route,db,input('withdraw'));assert.equal(rows.length,2);assert.equal(rows[1].previous_receipt_id,rows[0].id);assert.equal(rows[0].marketing,1);assert.equal(rows[1].marketing,0);assert.equal((await consentContext(req(cookie),route,db)).data.state,'rejected');});
test('POST obsoleto retorna 409 com versões atuais, sem escrita',async()=>{const {db,rows}=fixture();const r=await worker.fetch(new Request('https://yshorts.site/api/public/consent',{method:'POST',headers:{Origin:'https://yshorts.site','Content-Type':'application/json'},body:JSON.stringify({...input(),path:'/f/quiz',documentSetId:'old'})}),{DB:db});assert.equal(r.status,409);assert.equal((await r.json()).documentSetId,'docs');assert.equal(rows.length,0);});
test('eventos opcionais exigem estatísticas no servidor; sessão técnica preservada sem UTM',async()=>{const {db,batches}=fixture();async function send(type){return worker.fetch(new Request('https://yshorts.site/api/public/events',{method:'POST',headers:{Origin:'https://yshorts.site','Content-Type':'application/json',Authorization:'Bearer '+'a'.repeat(64)},body:JSON.stringify({path:'/f/quiz',events:[{id:'event-1',type,nodeId:'start',utm:{utm_source:'teste'}}]})}),{DB:db});}for(const type of ['video_started','video_completed','choice_selected','offer_shown','checkout_attempt'])assert.equal((await send(type)).status,403);assert.equal(batches.length,0);assert.equal((await send('session_started')).status,200);assert.equal(batches[0][0].args[3],null);assert.equal(batches[0][0].args[5],'{}');});
test('servidor permite métricas com recibo estatístico e impede após revogação',async()=>{const {db,route,batches}=fixture();const cookie=(await recordConsent(req(),route,db,input('customize'))).headers.get('Set-Cookie').split(';')[0];const send=()=>worker.fetch(new Request('https://yshorts.site/api/public/events',{method:'POST',headers:{Origin:'https://yshorts.site',Cookie:cookie,'Content-Type':'application/json',Authorization:'Bearer '+'a'.repeat(64)},body:JSON.stringify({path:'/f/quiz',events:[{id:'event',type:'video_started',nodeId:'start'}]})}),{DB:db});assert.equal((await send()).status,200);await recordConsent(req(cookie),route,db,input('withdraw'));assert.equal((await send()).status,403);assert.equal(batches.length,1);});
test('origem e tamanho do payload protegidos no endpoint',async()=>{const {db}=fixture();for(const [origin,body,status] of [['https://evil.test',JSON.stringify({...input(),path:'/f/quiz'}),403],['https://yshorts.site',JSON.stringify({path:'x'.repeat(5000)}),413]]){const r=await worker.fetch(new Request('https://yshorts.site/api/public/consent',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body}),{DB:db});assert.equal(r.status,status);}});
test('expurgo usa somente validade e migrations são idempotentes',async()=>{let sql;await purgeExpiredReceipts({prepare(s){sql=s;return {async run(){}};}});assert.match(sql,/expires_at<=unixepoch\(\)/);for(const f of ['0001_compliance_documents','0002_consent_receipts','0003_public_routes']){const s=await readFile(new URL('../migrations/'+f+'.sql',import.meta.url),'utf8');assert.match(s,/CREATE TABLE IF NOT EXISTS/);}});

test('navegador: legado ignorado, armazenamento bloqueado, tags só após registro e revogação entre abas',async()=>{
 const {mountConsent}=await import('../consent.js');
 const saved=Object.fromEntries(['window','document','location','localStorage','BroadcastChannel','fetch','setInterval','setTimeout','clearTimeout'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const listeners={},scripts=[],commands=[],channels=[];let root,mode='unknown',fail=false,banners=0,cookieWrites=0;
 try{
  globalThis.window={addEventListener(n,fn){listeners[n]=fn;}};
  globalThis.location={pathname:'/f/quiz'};
  globalThis.localStorage={get length(){throw Error('bloqueado');},getItem(){return 'yes';},setItem(){throw Error('bloqueado');}};
  globalThis.document={get cookie(){return '';},set cookie(value){cookieWrites++;},head:{append(s){scripts.push(s);}},body:{append(s){root=s;banners++;}},createElement(tag){if(tag==='script')return {};const elements={'[name="analytics"]':{checked:false},'[name="marketing"]':{checked:false},'[data-privacy]':{},'[role="status"]':{textContent:''}};return {innerHTML:'',setAttribute(){},querySelector(s){return elements[s];},addEventListener(n,fn){this.click=fn;},remove(){this.removed=true;}};}};
  globalThis.BroadcastChannel=class{constructor(){channels.push(this);}postMessage(message){commands.push(message);}};
  globalThis.setInterval=()=>0;globalThis.setTimeout=()=>0;globalThis.clearTimeout=()=>{};
  globalThis.fetch=async(url,options)=>{if(fail)throw Error('offline');if(options.method==='POST'){const body=JSON.parse(options.body);mode=body.action==='accept'?'accepted':'rejected';}return Response.json({...empty,state:mode,expiresAt:Date.now()/1000+100,categories:{necessary:true,analytics:mode==='accepted',marketing:mode==='accepted'}});};
  const c=mountConsent({pixelEnabled:true,pixelId:'123456789'});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(c.canTrack('meta'),false);assert.equal(scripts.length,0);assert.equal(window.fbq,undefined);
  fail=true;await root.click({target:{dataset:{choice:'accept'}}});assert.equal(c.canTrack('meta'),false);assert.equal(scripts.length,0);assert.match(root.querySelector('[role="status"]').textContent,/vídeo e a compra estão disponíveis/);
  fail=false;await root.click({target:{dataset:{choice:'accept'}}});assert.equal(c.canTrack('meta'),true);assert.equal(scripts.length,1);assert.equal(scripts[0].src,'https://connect.facebook.net/en_US/fbevents.js');assert.ok(window.fbq.queue.some(a=>a[0]==='consent'&&a[1]==='grant'));
  window.fbq.callMethod=(...args)=>commands.push(args);
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  const stableBanners=banners,stableCookies=cookieWrites,stableCommands=commands.length;
  for(let i=0;i<3;i++){listeners.focus();await settle();channels[0].onmessage({data:'changed'});await settle();}
  assert.equal(banners,stableBanners);assert.equal(cookieWrites,stableCookies);assert.equal(commands.length,stableCommands);assert.equal(c.canTrack('meta'),true);
  fail=true;listeners.focus();await settle();assert.equal(c.canTrack('meta'),false);assert.equal(banners,stableBanners+1);
  const offlineCookies=cookieWrites,offlineCommands=commands.length;
  for(let i=0;i<3;i++){listeners.focus();await settle();}
  assert.equal(banners,stableBanners+1);assert.equal(cookieWrites,offlineCookies);assert.equal(commands.length,offlineCommands);
  fail=false;listeners.focus();await settle();assert.equal(c.canTrack('meta'),true);
  channels[0].onmessage({data:'block'});assert.equal(c.canTrack('meta'),false);assert.ok(commands.some(a=>a[0]==='consent'&&a[1]==='revoke'));assert.equal(window.fbq.queue.length,0);
  await root.click({target:{dataset:{choice:'reject'}}});assert.equal(c.canTrack('meta'),false);assert.equal(c.data.state,'rejected');
  channels[0].onmessage({data:'changed'});await settle();
  const rejectedBanners=banners,rejectedCookies=cookieWrites,rejectedCommands=commands.length;
  for(let i=0;i<3;i++){listeners.focus();await settle();}
  fail=true;listeners.focus();await settle();
  assert.equal(c.data.state,'rejected');assert.equal(banners,rejectedBanners);assert.equal(cookieWrites,rejectedCookies);assert.equal(commands.length,rejectedCommands);
 }finally{for(const [key,descriptor] of Object.entries(saved)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
});

test('resposta antiga em voo não libera tags depois de bloqueio entre abas',async()=>{let finish;const c=createConsent({path:'/f/quiz',request:()=>new Promise(resolve=>{finish=resolve;})});const loading=c.refresh();c.block();finish({...empty,state:'accepted',categories:{analytics:true,marketing:true},expiresAt:Date.now()/1000+100});await loading;assert.equal(c.canTrack('meta'),false);});

test('migrations compatíveis com schema real, executáveis duas vezes e constraints transacionais',async()=>{
 const {DatabaseSync}=await import('node:sqlite');const db=new DatabaseSync(':memory:');
 try{
  const ddl=await readFile(new URL('../docs/d1-schema-producao-2026-11-11.sql',import.meta.url),'utf8');const triggers=ddl.match(/CREATE TRIGGER[\s\S]*?^END;/gm)||[];db.exec(ddl.replace(/CREATE TRIGGER[\s\S]*?^END;/gm,''));for(const trigger of triggers)db.exec(trigger);
  for(let i=0;i<2;i++)for(const name of ['0001_compliance_documents','0002_consent_receipts','0003_public_routes'])db.exec(await readFile(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
  db.exec("INSERT INTO workspace(id,revision,data) VALUES('main',1,'{}')");assert.throws(()=>db.exec("UPDATE workspace SET revision=0 WHERE id='main'"),/CHECK/);
  db.exec('BEGIN');db.exec("INSERT INTO publications(funnel_id,slug,version,snapshot) VALUES('quiz','quiz',1,'{}')");assert.throws(()=>db.exec("INSERT INTO publication_document_sets(id,workspace_id,funnel_id,publication_version,template_version,profile_hash,content_hash,documents_json) VALUES('d','main','quiz',1,'v','h','h','invalid')"),/CHECK/);db.exec('ROLLBACK');assert.equal(db.prepare('SELECT count(*) AS total FROM publications').get().total,0);
  assert.throws(()=>db.exec("INSERT INTO public_routes VALUES('host.test','/','main','quiz',2)"),/CHECK/);
 }finally{db.close();}
});

test('public_routes resolve publicação de conta pelo ID composto e recusa vínculo desativado',async()=>{
 const {resolvePublicRoute}=await import('../public-pages.js');let enabled=1;const queries=[];const db={prepare(sql){return {args:[],bind(...a){this.args=a;return this;},async all(){return {results:[{hostname:'custom.test',base_path:'/quiz',workspace_id:'conta',publication_id:'conta:quiz',enabled}]};},async first(){queries.push(this.args);return {workspace_id:'conta',enabled:1,snapshot:JSON.stringify({id:'quiz'})};}};}};
 const r=await resolvePublicRoute('custom.test','/quiz/privacidade',{db});assert.equal(r.workspaceId,'conta');assert.equal(r.type,'document');assert.deepEqual(queries[0],['conta:quiz','conta']);enabled=0;assert.equal(await resolvePublicRoute('custom.test','/quiz',{db}),null);
});

for(const state of ['accepted','rejected','customized'])test('refresh de rotina preserva '+state+' durante GET e não notifica escolha idêntica',async()=>{
 let finish;const changes=[];const next={...empty,state,expiresAt:200,categories:{necessary:true,analytics:state==='accepted',marketing:state==='accepted'}};
 const c=createConsent({path:'/f/quiz',clock:()=>100,onChange:d=>changes.push(d),request:()=>new Promise(resolve=>{finish=resolve;})});
 let p=c.refresh();finish(next);await p;assert.equal(changes.length,1);
 p=c.refresh();assert.equal(c.data.state,state);assert.equal(c.canTrack('meta'),state==='accepted');assert.equal(changes.length,1);
 finish(structuredClone(next));await p;assert.equal(changes.length,1);assert.equal(c.data.state,state);
});
test('refresh bloqueia resposta desconhecida ou expirada e apresenta novas versões',async()=>{
 for(const response of [{...empty},{...empty,state:'accepted',expiresAt:99},{...empty,documentSetId:'novos-docs'}]){
 let next={...empty,state:'accepted',expiresAt:200,categories:{necessary:true,analytics:true,marketing:true}};const changes=[];
 const c=createConsent({path:'/f/quiz',clock:()=>100,onChange:d=>changes.push(d),request:async()=>next});await c.refresh();next=response;await c.refresh();assert.equal(c.canTrack('meta'),false);assert.equal(c.data.state,'unknown');assert.equal(changes.length,2);assert.equal(c.data.documentSetId,response.documentSetId);
 }
});
for(const state of ['unknown','rejected','accepted','customized'])test('falha de rede repetida no refresh: '+state,async()=>{
 let fail=false;const changes=[],next={...empty,state,expiresAt:200,categories:{necessary:true,analytics:state==='accepted',marketing:state==='accepted'}};
 const c=createConsent({path:'/f/quiz',clock:()=>100,onChange:d=>changes.push(d),request:async()=>{if(fail)throw Error('offline');return next;}});
 await c.refresh();fail=true;for(let i=0;i<4;i++)await c.refresh();assert.equal(c.canTrack('meta'),false);assert.equal(changes.length,state==='accepted'?2:1);assert.equal(c.data.state,state==='accepted'?'unknown':state);
});
test('refresh concorrente e resposta de escolha antiga não desfazem bloqueio explícito',async()=>{
 const requests=[],c=createConsent({path:'/f/quiz',request:()=>new Promise(resolve=>requests.push(resolve))});const accepted={...empty,state:'accepted',expiresAt:Date.now()/1000+100,categories:{necessary:true,analytics:true,marketing:true}};
 const old=c.refresh(),latest=c.refresh();requests[1](empty);await latest;requests[0](accepted);await old;assert.equal(c.canTrack('meta'),false);
 const saving=c.choose('accept',{});c.block();requests[2](accepted);assert.equal(await saving,false);assert.equal(c.canTrack('meta'),false);
});

test('falha de refresh também bloqueia personalização que autoriza apenas estatísticas',async()=>{
 let fail=false;const c=createConsent({path:'/f/quiz',clock:()=>100,request:async()=>{if(fail)throw Error('offline');return {...empty,state:'customized',expiresAt:200,categories:{necessary:true,analytics:true,marketing:false}};}});
 await c.refresh();assert.equal(c.canTrack('analytics'),true);fail=true;await c.refresh();assert.equal(c.canTrack('analytics'),false);assert.equal(c.data.state,'unknown');
});
