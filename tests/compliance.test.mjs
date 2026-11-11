import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyAdvertiserProfile,resolveAdvertiserProfile,normalizeComplianceState,validateCNPJ,normalizeWhatsApp,detectPlaceholder,validatePublication,buildPublicationDocuments,publicComplianceSnapshot,validateComplianceFormat} from '../compliance.js';
import {initialState} from '../model.js';
import {emptyAccountWorkspace} from '../accounts.js';
import './loader.mjs';
const {default:worker,publish,complianceCheck,validateConfig}=await import('../worker.js');
// Dados sintéticos usados apenas nos testes; nunca preenchem o produto.
function fixture(){
 const state={schemaVersion:1,advertiserProfile:{brandName:'Marca de teste',logo:'/media/logo',legalType:'PJ',legalName:'Empresa de Teste Ltda',cnpj:'11.222.333/0001-81',email:'suporte@marca.test',whatsapp:'+55 (11) 98765-4321',address:{street:'Rua de Teste',number:'12',complement:'',district:'Centro',city:'São Paulo',state:'SP',zip:'01001-000'},billingToken:'privado'},products:[],media:[],domains:[],funnels:[{id:'funil',name:'Quiz',advertiserOverride:{},publicPresentation:{title:'Conheça a oferta',description:'Escolha seu caminho.'},compliance:{refund:{withdrawalDays:7,requestInstructions:'Solicite pelo e-mail de contato.'}},graph:{startId:'a',nodes:[{id:'a',title:'Oferta',kind:'offer',mediaId:'video',x:0,y:0,choices:[],cta:'Comprar',checkoutUrl:'https://checkout.marca.test'}]}}]};
 return {state,funnel:state.funnels[0],media:[{id:'video',kind:'video',src:'/media/video',cloud:true},{id:'logo',kind:'image',src:'/media/logo',cloud:true}]};
}
async function ready(){const ctx=fixture();ctx.documents=await buildPublicationDocuments(ctx.state,ctx.funnel);ctx.funnel.compliance.legalReview={documentHash:ctx.documents.documentHash,reviewedAt:new Date().toISOString()};return ctx;}
const codes=ctx=>validatePublication(ctx).issues.map(i=>i.code);
function dbMock(ctx,{revision=1}={}){
 const writes=[],prepared=[];const env={DB:{prepare(sql){const q={sql,args:[],bind(...args){this.args=args;return this;},async first(){if(sql.includes('FROM publications'))return null;if(sql.includes('FROM admin_sessions'))return {user_id:null};return {data:JSON.stringify(ctx.state),revision};},async all(){if(sql.includes('FROM media'))return {results:ctx.media.filter(m=>m.cloud).map(m=>({id:m.id,name:m.id,kind:m.kind,duration:4,size_bytes:100,mime_type:m.kind==='image'?'image/png':'video/mp4'}))};return {results:[]};},async run(){writes.push(this);return {meta:{changes:1}};}};prepared.push(q);return q;},async batch(items){writes.push(...items);return items.map(()=>({meta:{changes:1}}));}}};return {env,writes,prepared};
}
const req=(path,body)=>new Request('https://painel.test'+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://painel.test'},body:JSON.stringify(body)});
test('perfil vazio nos workspaces main e de conta, normalização compatível com antigos',()=>{
 assert.deepEqual(initialState().advertiserProfile,emptyAdvertiserProfile());assert.deepEqual(emptyAccountWorkspace().advertiserProfile,emptyAdvertiserProfile());
 const state=normalizeComplianceState({funnels:[{id:'legado'}]});assert.deepEqual(state.funnels[0].advertiserOverride,{});assert.equal(state.funnels[0].compliance.refund.withdrawalDays,7);assert.deepEqual(state.funnels[0].publicPresentation,{title:'',description:''});
});
test('herança, override parcial e strings vazias não apagam dados nem mutam entradas',()=>{
 const {state}=fixture(),before=structuredClone(state.advertiserProfile);const result=resolveAdvertiserProfile(state.advertiserProfile,{brandName:'Outra marca',legalName:' ',address:{city:'Santos',street:''},adminSecret:'não publicar'});
 assert.equal(result.brandName,'Outra marca');assert.equal(result.legalName,before.legalName);assert.equal(result.address.city,'Santos');assert.equal(result.address.street,before.address.street);assert.equal(result.adminSecret,undefined);assert.deepEqual(state.advertiserProfile,before);
});
test('CNPJ aceita formato e dígitos corretos e rejeita entradas inválidas',()=>{
 for(const value of ['11.222.333/0001-81','11222333000181','04.252.011/0001-10'])assert.equal(validateCNPJ(value),true,value);
 for(const value of ['',null,'00000000000000','11111111111111','11.222.333/0001-82','11x222333000181','1122233300018'])assert.equal(validateCNPJ(value),false,String(value));
});
test('WhatsApp brasileiro exige país e DDD e gera somente wa.me seguro',()=>{
 assert.equal(normalizeWhatsApp('+55 (11) 98765-4321'),'https://wa.me/5511987654321');assert.equal(normalizeWhatsApp('551132345678'),'https://wa.me/551132345678');
 for(const value of ['11987654321','+1 202 555 1234','javascript:5511987654321','PENDENTE','5511999999999','551112345678',''])assert.equal(normalizeWhatsApp(value),'',value);
});
for(const value of ['','   ','contato@<dominio>','<dominio>','PENDENTE','xxx','exemplo','suporte@seudominio.com','meudominio.com'])test('placeholder: '+JSON.stringify(value),()=>assert.equal(detectPlaceholder(value),true));
test('PJ completo fica pronto e avisos não bloqueiam',async()=>{const ctx=await ready(),r=validatePublication(ctx);assert.equal(r.ready,true,JSON.stringify(r.issues));assert.ok(r.warnings.some(i=>i.code==='EDITORIAL_REVIEW'));});
test('PF dispensa CNPJ mas exige nome completo',async()=>{const ctx=await ready();ctx.state.advertiserProfile.legalType='PF';ctx.state.advertiserProfile.cnpj='';ctx.state.advertiserProfile.legalName='Maria da Silva';assert.ok(!codes(ctx).includes('CNPJ_INVALID'));assert.ok(!codes(ctx).includes('PF_FULL_NAME'));ctx.state.advertiserProfile.legalName='Maria';assert.ok(codes(ctx).includes('PF_FULL_NAME'));});
test('e-mail e WhatsApp placeholder são bloqueantes e têm destino de correção',async()=>{const ctx=await ready();ctx.state.advertiserProfile.email='contato@<dominio>';ctx.state.advertiserProfile.whatsapp='PENDENTE';const r=validatePublication(ctx);assert.equal(r.ready,false);for(const code of ['EMAIL_INVALID','WHATSAPP_INVALID'])assert.equal(r.issues.find(i=>i.code===code).action,'open-identity');});
test('endereço parcial gera warning sem bloquear',async()=>{const ctx=await ready();delete ctx.state.advertiserProfile.address.street;assert.ok(!codes(ctx).includes('ADDRESS_STREET'));assert.equal(validatePublication(ctx).warnings.filter(i=>i.code==='SELLER_ADDRESS_MISSING').length,1);assert.ok(!codes(ctx).includes('ADDRESS_COMPLEMENT'));});
test('logo exige mídia disponível do workspace ou HTTPS, rejeita protocolos perigosos',async()=>{const ctx=await ready();for(const logo of ['/media/de-outro-workspace','javascript:alert(1)','http://marca.test/logo.png']){ctx.state.advertiserProfile.logo=logo;assert.ok(codes(ctx).includes('LOGO_REQUIRED'));}ctx.state.advertiserProfile.logo='https://marca.test/logo.png';assert.ok(!codes(ctx).includes('LOGO_REQUIRED'));ctx.state.advertiserProfile.logo='logo';assert.ok(!codes(ctx).includes('LOGO_REQUIRED'));});
test('checkouts e Pixel são verificados no checklist',async()=>{const ctx=await ready();ctx.funnel.graph.nodes[0].checkoutUrl='';ctx.funnel.pixelEnabled=true;ctx.funnel.pixelId='';assert.ok(codes(ctx).includes('CHECKOUT_MISSING'));assert.ok(codes(ctx).includes('PIXEL_ID'));});
test('conflitos de rotas legais nos dois sentidos, raiz e subcaminho',async()=>{const ctx=await ready();for(const base of ['/','/quiz']){ctx.state.domains=[{hostname:'marca.test',path:base,funnelId:'funil'},{hostname:'marca.test',path:base.replace(/\/$/,'')+'/termos',funnelId:'outro'}];assert.ok(codes(ctx).includes('LEGAL_ROUTE_CONFLICT'));ctx.state.domains.reverse();ctx.state.domains[0].funnelId='funil';ctx.state.domains[1].funnelId='outro';assert.ok(codes(ctx).includes('LEGAL_ROUTE_CONFLICT'));}ctx.state.domains[0].enabled=false;assert.ok(!codes(ctx).includes('LEGAL_ROUTE_CONFLICT'));});
test('documentos ausentes, placeholders e revisão antiga bloqueiam',async()=>{const ctx=await ready();ctx.documents.privacy='PENDENTE';assert.ok(codes(ctx).includes('LEGAL_DOCUMENTS'));delete ctx.documents;assert.ok(codes(ctx).includes('LEGAL_REVIEW'));assert.ok(codes(ctx).includes('LEGAL_DOCUMENTS'));});
test('hash invalida revisão ao mudar responsável, oferta, apresentação ou política',async()=>{for(const mutate of [c=>c.state.advertiserProfile.legalName='Nova Empresa',c=>c.funnel.graph.nodes[0].checkoutUrl='https://checkout.marca.test/nova',c=>c.funnel.publicPresentation.title='Novo título',c=>c.funnel.compliance.refund.requestInstructions='Novo procedimento']){const ctx=await ready(),before=ctx.documents.documentHash;mutate(ctx);ctx.documents=await buildPublicationDocuments(ctx.state,ctx.funnel);assert.notEqual(ctx.documents.documentHash,before);assert.ok(codes(ctx).includes('LEGAL_REVIEW'));}});
test('hash ignora dados administrativos e revisão em si',async()=>{const ctx=await ready();ctx.state.advertiserProfile.billingToken='mudou';const docs=await buildPublicationDocuments(ctx.state,ctx.funnel);assert.equal(docs.documentHash,ctx.documents.documentHash);});
test('aviso educativo recomendado para saúde, bebês e pets sem bloquear',async()=>{const ctx=await ready();ctx.funnel.name='Rotina do bebê';assert.ok(validatePublication(ctx).warnings.some(i=>i.code==='EDUCATIONAL_RECOMMENDED'));assert.equal(validatePublication(ctx).ready,true);});
test('rascunhos incompletos são aceitos, formatos inválidos são rejeitados',()=>{const state=initialState();assert.doesNotThrow(()=>validateConfig(state));state.funnels[0].pixelId='pendente';assert.doesNotThrow(()=>validateConfig(state));for(const profile of [{email:123},{legalType:'LTDA'},{address:[]}])assert.throws(()=>validateComplianceFormat({advertiserProfile:profile,funnels:[]}));});
test('snapshot inclui somente perfil público, logo normalizada e configurações explicitadas',async()=>{const ctx=await ready();ctx.funnel.compliance.adminSecret='privado';const snapshot=publicComplianceSnapshot(ctx.state,ctx.funnel,ctx.media);assert.equal(snapshot.advertiserProfile.billingToken,undefined);assert.equal(snapshot.compliance.adminSecret,undefined);assert.equal(snapshot.advertiserProfile.whatsapp,'https://wa.me/5511987654321');assert.equal(snapshot.logo,'/media/logo');assert.equal(snapshot.complianceVersion,1);assert.equal(snapshot.advertiserOverride,undefined);});
test('API direta publish 422 sem escritas para identidade pendente',async()=>{const ctx=await ready();ctx.state.advertiserProfile.email='PENDENTE';const {env,writes}=dbMock(ctx);const res=await publish(req('/api/admin/publish',{funnelId:'funil',revision:1}),env);assert.equal(res.status,422);const data=await res.json();assert.ok(data.error.issues.some(i=>i.code==='EMAIL_INVALID'));assert.equal(writes.length,0);});
test('publicação válida captura perfil e torna logo pública com escopo de workspace',async()=>{const ctx=await ready();const {env,writes}=dbMock(ctx);const res=await publish(req('/api/admin/publish',{funnelId:'funil',revision:1}),env);assert.equal(res.status,200,JSON.stringify(await res.clone().json()));const write=writes.find(q=>q.sql.includes('INSERT INTO publications'));const snapshot=JSON.parse(write.args[3]);assert.equal(snapshot.advertiserProfile.legalName,ctx.state.advertiserProfile.legalName);assert.equal(snapshot.documentSetId,snapshot.documentSet.documentSetId);const documentWrite=writes.find(q=>q.sql.includes('INSERT INTO publication_document_sets'));assert.equal(documentWrite.args[0],snapshot.documentSetId);assert.deepEqual(JSON.parse(documentWrite.args[7]),snapshot.documentSet);assert.equal(snapshot.documentSet.contentHash,ctx.documents.documentHash);assert.equal(snapshot.documentSet.publicationVersion,1);assert.equal(snapshot.documentSet.workspaceId,'main');assert.match(snapshot.documentSet.publishedAt,/^202/);assert.ok(!JSON.stringify(snapshot).includes('billingToken'));assert.ok(writes.some(q=>q.sql.includes('is_public=1')&&q.args[0]==='logo'&&q.args[1]==='main'));});
test('check autenticado sem escritas e publicação concordam sobre prontidão',async()=>{const ctx=await ready(),{env,writes}=dbMock(ctx);const request=req('/api/admin/compliance/check',{funnelId:'funil',revision:1});request.headers.set('Cookie','ys_session='+'a'.repeat(64));const res=await worker.fetch(request,env);assert.equal(res.status,200);assert.equal((await res.json()).ready,true);assert.equal(writes.length,0);});
test('check rejeita revisão desatualizada e funil de outro workspace',async()=>{const ctx=await ready(),{env}=dbMock(ctx);await assert.rejects(complianceCheck(req('/api/admin/compliance/check',{funnelId:'funil',revision:0}),env),e=>e.status===409);await assert.rejects(complianceCheck(req('/api/admin/compliance/check',{funnelId:'outro',revision:1}),env),e=>e.status===404);});
test('perfil salvo no rascunho não modifica snapshots já publicados',async()=>{const ctx=await ready(),snapshot=structuredClone(publicComplianceSnapshot(ctx.state,ctx.funnel,ctx.media));ctx.state.advertiserProfile.brandName='Nova marca';assert.equal(snapshot.advertiserProfile.brandName,'Marca de teste');assert.notEqual(snapshot.advertiserProfile.brandName,publicComplianceSnapshot(ctx.state,ctx.funnel,ctx.media).advertiserProfile.brandName);});
for(const workspaceId of ['main','conta-a'])test('PUT workspace permite perfil incompleto e preserva publicação: '+workspaceId,async()=>{
 const ctx=fixture(),oldPublished={version:3,slug:'inalterado'};ctx.state.funnels[0].published=oldPublished;
 const {env,writes}=dbMock(ctx),originalPrepare=env.DB.prepare;
 env.DB.prepare=sql=>{const q=originalPrepare(sql);if(sql.includes('FROM admin_sessions'))q.first=async()=>workspaceId==='main'?{user_id:null}:{user_id:'user',workspace_id:workspaceId,email:'login@marca.test',role:'member',status:'active'};return q;};
 const next=structuredClone(ctx.state);next.advertiserProfile={brandName:'Nova marca'};next.funnels[0].published={version:99};
 const request=new Request('https://painel.test/api/admin/workspace',{method:'PUT',headers:{Origin:'https://painel.test','Content-Type':'application/json',Cookie:'ys_session='+'a'.repeat(64)},body:JSON.stringify({revision:1,state:next})});
 const response=await worker.fetch(request,env);assert.equal(response.status,200,JSON.stringify(await response.clone().json()));
 const update=writes.find(q=>q.sql.startsWith('UPDATE '));assert.ok(update.sql.includes(workspaceId==='main'?'UPDATE workspace ':'UPDATE account_workspaces '));assert.equal(update.args[1],workspaceId);
 const saved=JSON.parse(update.args[0]);assert.equal(saved.advertiserProfile.brandName,'Nova marca');assert.equal(saved.advertiserProfile.email,'');assert.deepEqual(saved.funnels[0].published,oldPublished);
});
test('GET workspace normaliza campos antigos e inclui imagens disponíveis para logo',async()=>{
 const ctx=fixture();delete ctx.state.advertiserProfile;delete ctx.funnel.publicPresentation;delete ctx.funnel.compliance;
 const {env}=dbMock(ctx);const request=new Request('https://painel.test/api/admin/workspace',{headers:{Cookie:'ys_session='+'a'.repeat(64)}});
 const response=await worker.fetch(request,env);assert.equal(response.status,200);const {state}=await response.json();assert.deepEqual(state.advertiserProfile,emptyAdvertiserProfile());assert.deepEqual(state.funnels[0].publicPresentation,{title:'',description:''});assert.ok(state.media.some(m=>m.id==='logo'&&m.kind==='image'));
});
test('nova publicação sem revisão ou com perfil alterado retorna 422 sem escritas',async()=>{
 for(const change of [ctx=>delete ctx.funnel.compliance.legalReview,ctx=>ctx.state.advertiserProfile.legalName='Outra Empresa']){
 const ctx=await ready();change(ctx);const {env,writes}=dbMock(ctx);const response=await publish(req('/api/admin/publish',{funnelId:'funil',revision:1}),env);assert.equal(response.status,422);assert.ok((await response.json()).issues.some(i=>i.code==='LEGAL_REVIEW'));assert.equal(writes.length,0);
 }
});

test('lote real de publish reverte workspace, snapshot, documentos e mídias em falha tardia ou revisão concorrente',async()=>{
 const {DatabaseSync}=await import('node:sqlite');const {readFile}=await import('node:fs/promises');
 for(const workspaceId of ['main','conta-a'])for(const failure of ['rota','revisao']){
  const ctx=await ready();ctx.state.domains=[{hostname:'marca.test',path:'/',funnelId:'funil',enabled:true}];
  const {env,writes}=dbMock(ctx);env.workspaceId=workspaceId;
  assert.equal((await publish(req('/api/admin/publish',{funnelId:'funil',revision:1}),env)).status,200);
  const db=new DatabaseSync(':memory:');
  try{
   const ddl=await readFile(new URL('../docs/d1-schema-producao-2026-11-11.sql',import.meta.url),'utf8');db.exec(ddl.replace(/CREATE TRIGGER[\s\S]*?^END;/gm,''));
   for(const name of ['0001_compliance_documents','0002_consent_receipts','0003_public_routes'])db.exec(await readFile(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
   const table=workspaceId==='main'?'workspace':'account_workspaces',revision=failure==='revisao'?2:1;
   db.prepare('INSERT INTO '+table+'(id,revision,data) VALUES(?,?,?)').run(workspaceId,revision,JSON.stringify(ctx.state));
   if(failure==='rota')db.exec("INSERT INTO public_routes VALUES('marca.test','/','outro','outro:quiz',1)");
   db.exec('BEGIN');
   assert.throws(()=>{for(const q of writes)db.prepare(q.sql).run(...q.args);},failure==='rota'?/UNIQUE/:/CHECK/);
   db.exec('ROLLBACK');
   assert.equal(db.prepare('SELECT revision FROM '+table+' WHERE id=?').get(workspaceId).revision,revision);
   for(const table of ['publications','publication_document_sets'])assert.equal(db.prepare('SELECT count(*) AS n FROM '+table).get().n,0);
   assert.equal(db.prepare('SELECT count(*) AS n FROM public_routes').get().n,failure==='rota'?1:0);
  }finally{db.close();}
 }
});

test('sem dados do vendedor publica com warnings e documentos sem campos vazios',async()=>{
 for(const value of ['', '   ', null]){
 const ctx=fixture();Object.assign(ctx.state.advertiserProfile,{legalName:value,cnpj:value,email:value,whatsapp:value,address:null});
 ctx.documents=await buildPublicationDocuments(ctx.state,ctx.funnel);ctx.funnel.compliance.legalReview={documentHash:ctx.documents.documentHash,reviewedAt:new Date().toISOString()};
 const r=validatePublication(ctx);assert.equal(r.ready,true,JSON.stringify(r.issues));
 for(const field of ['LEGAL_NAME','CNPJ','EMAIL','WHATSAPP','ADDRESS'])assert.equal(r.warnings.find(i=>i.code==='SELLER_'+field+'_MISSING').severity,'warning');
 for(const key of ['privacy','terms','refund']){assert.doesNotMatch(ctx.documents[key],/PENDENTE|undefined|null|<|CNPJ: \.|: \.|\.\./);assert.match(ctx.documents[key],/Fornecedor e controlador: Marca de teste\./);assert.match(ctx.documents[key],/canal de atendimento indicado na confirmação da compra/);}
 const {env}=dbMock(ctx);assert.equal((await publish(req('/api/admin/publish',{funnelId:'funil',revision:1}),env)).status,200);
 }
});
test('dados preenchidos inválidos e placeholders seguem bloqueantes',async()=>{
 for(const [field,value,code] of [['legalName','PENDENTE','LEGAL_NAME_REQUIRED'],['cnpj','PENDENTE','CNPJ_INVALID'],['cnpj','11.222.333/0001-82','CNPJ_INVALID'],['email','email inválido','EMAIL_INVALID'],['whatsapp','123','WHATSAPP_INVALID']]){const ctx=await ready();ctx.state.advertiserProfile[field]=value;assert.ok(codes(ctx).includes(code),field);}
 for(const [field,value,code] of [['street','PENDENTE','ADDRESS_STREET'],['complement','xxx','ADDRESS_COMPLEMENT'],['state','ZZ','ADDRESS_STATE_INVALID'],['zip','123','ADDRESS_ZIP_INVALID']]){const ctx=await ready();ctx.state.advertiserProfile.address={ [field]:value };assert.ok(codes(ctx).includes(code),field);}
 const ctx=await ready();Object.assign(ctx.state.advertiserProfile,{legalType:'PF',legalName:''});assert.ok(!codes(ctx).includes('PF_FULL_NAME'));
});
test('publicação preserva opção do banner e desligá-lo gera apenas warning',async()=>{
 for(const value of [undefined,true,false]){const ctx=await ready();if(value!==undefined)ctx.funnel.cookieBannerEnabled=value;const result=validatePublication(ctx);assert.equal(result.ready,true,JSON.stringify(result.issues));assert.equal(result.warnings.filter(i=>i.code==='COOKIE_BANNER_OFF'&&i.severity==='warning').length,value===false?1:0);const {env,writes}=dbMock(ctx);const response=await publish(req('/api/admin/publish',{funnelId:'funil',revision:1}),env);assert.equal(response.status,200);const snapshot=JSON.parse(writes.find(q=>q.sql.includes('INSERT INTO publications')).args[3]);assert.equal(snapshot.cookieBannerEnabled,value!==false);}
});
