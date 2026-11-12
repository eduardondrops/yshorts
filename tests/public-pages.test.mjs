import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {generateLegalDocuments,publicationDocumentSet,documentSetStatement} from '../legal-pages.js';
import {resolvePublicRoute,renderPublicFunnelHTML,renderLegalHTML,renderPlatformPrivacy,safePublicLink} from '../public-pages.js';
import './loader.mjs';
const {default:worker}=await import('../worker.js');
const inputs={advertiserProfile:{brandName:'Marca Solar',legalName:'Solar Ltda',legalType:'PJ',cnpj:'11.222.333/0001-81',email:'suporte@solar.test',whatsapp:'5511987654321',address:{street:'Rua Solar',number:'10',city:'São Paulo',state:'SP',zip:'01001-000'}},publicPresentation:{title:'Seu caminho',description:'Explore os vídeos.'},compliance:{educationalNotice:{enabled:true,text:'Conteúdo educativo. Não substitui orientação de um pediatra ou profissional de saúde.'},metaNonAffiliation:true,refund:{requestInstructions:'Solicite pelo e-mail de suporte.'}},product:{name:'Curso',description:'Curso educativo'},offers:[{title:'Curso',cta:'Comprar',checkoutUrl:'https://checkout.solar.test'}],pixel:{enabled:false,id:''}};
async function setup(domains=[]){const docs=await generateLegalDocuments(inputs),snapshot={id:'quiz',name:'Quiz',advertiserProfile:inputs.advertiserProfile,publicPresentation:inputs.publicPresentation,compliance:inputs.compliance,logo:'/media/logo',documentSet:publicationDocumentSet(docs,{workspaceId:'main',funnelId:'quiz',version:1})};const pub={funnel_id:'quiz',slug:'solar',workspace_id:'main',enabled:1,version:1,snapshot:JSON.stringify(snapshot)},queries=[];const db={prepare(sql){return {bind(...args){this.args=args;return this;},async all(){return {results:[]};},async first(){queries.push([sql,this.args]);if(sql.includes('FROM workspace'))return {data:JSON.stringify({domains})};if(sql.includes('FROM publications'))return pub.enabled&&(this.args[0]==='solar'||this.args[0]==='quiz'&&this.args[1]==='main')?pub:null;return null;}};}};return {db,pub,snapshot,queries};}
test('plataforma resolve slug e sufixos legais sem misturá-los',async()=>{const c=await setup();for(const suffix of ['', '/privacidade','/termos','/reembolso']){const r=await resolvePublicRoute('yshorts.site','/f/solar'+suffix,{db:c.db});assert.equal(r.basePath,'/f/solar');assert.equal(r.type,suffix?'document':'funnel');}assert.equal(await resolvePublicRoute('yshorts.site','/f/solar/invalido',{db:c.db}),null);const r=await resolvePublicRoute('yshorts.site','/privacidade',{db:c.db});assert.equal(r.type,'platform');assert.equal(await resolvePublicRoute('yshorts.site','/termos',{db:c.db}),null);});
for(const base of ['/','/quiz'])test('custom raiz/subcaminho usa host e vínculo main: '+base,async()=>{const c=await setup([{hostname:'solar.test',path:base,funnelId:'quiz',enabled:true}]);for(const suffix of ['', 'privacidade','termos','reembolso']){const path=suffix?(base==='/'?'':base)+'/'+suffix:base;const r=await resolvePublicRoute('solar.test',path,{db:c.db});assert.ok(r);assert.equal(r.type,suffix?'document':'funnel');}assert.equal(await resolvePublicRoute('outro.test',base,{db:c.db}),null);assert.equal(await resolvePublicRoute('solar.test','/f/solar',{db:c.db}),null);assert.equal(await resolvePublicRoute('solar.test','/outro/privacidade',{db:c.db}),null);});
test('colisão, vínculo desativado, publicação ausente e desativada retornam null',async()=>{for(const domains of [[{hostname:'solar.test',path:'/',funnelId:'quiz'},{hostname:'solar.test',path:'/privacidade',funnelId:'quiz'}],[{hostname:'solar.test',path:'/',funnelId:'quiz',enabled:false}],[{hostname:'solar.test',path:'/',funnelId:'ausente'}]]){const c=await setup(domains);assert.equal(await resolvePublicRoute('solar.test','/privacidade',{db:c.db}),null);}const c=await setup();c.pub.enabled=0;assert.equal(await resolvePublicRoute('yshorts.site','/f/solar',{db:c.db}),null);});
test('HTML inicial mantém SEO e links rastreáveis com apresentação discreta',async()=>{
 const c=await setup(),r=await resolvePublicRoute('yshorts.site','/f/solar',{db:c.db});
 const html=renderPublicFunnelHTML(c.snapshot,r).split('<script>')[0];
 assert.match(html,/<img[^>]+width="30"[^>]+alt="Marca Solar"/);
 assert.match(html,/<h1 class="visually-hidden">Seu caminho<\/h1>/);
 assert.match(html,/<meta name="description" content="Explore os vídeos\."/);
 for(const key of ['privacidade','termos','reembolso'])assert.ok(html.includes('<a href="/f/solar/'+key+'">'));
 assert.match(html,/<a href="\/f\/solar\/privacidade#cookies" data-action="cookie-preferences">Cookies<\/a>/);
 assert.ok(html.includes('Este site não é afiliado à Meta ou ao Facebook.'));
 assert.match(html,/<p class="visually-hidden">Explore os vídeos\.<\/p>/);
 assert.match(html,/id="public-cookie-status" class="visually-hidden"/);
 assert.doesNotMatch(html,/class="public-header"|class="public-description"|Solar Ltda|11\.222|Rua Solar|mailto:|wa\.me|<button|gerado por IA/i);
 assert.match(html,/id="public-player"/);
 assert.match(html,/<div class="public-backdrop" aria-hidden="true"><img alt="" hidden><canvas width="32" height="57" hidden><\/canvas><\/div><header/);
});
test('XSS é escapado em shell e documentos; protocolos perigosos são omitidos',async()=>{const c=await setup(),r=await resolvePublicRoute('yshorts.site','/f/solar',{db:c.db}),attack='<img src=x onerror="alert(1)">';c.snapshot.publicPresentation.title=attack;c.snapshot.advertiserProfile.brandName=attack;c.snapshot.advertiserProfile.email='x" onclick="alert(1)';c.snapshot.logo='javascript:alert(1)';let html=renderPublicFunnelHTML(c.snapshot,r);assert.ok(!html.includes(attack));assert.ok(!html.includes('href="mailto:'));assert.ok(!html.includes('src="javascript:'));assert.ok(html.includes('&lt;img'));c.snapshot.documentSet.privacy='Política\n\n'+attack;html=renderLegalHTML(c.snapshot,{...r,document:'privacy'});assert.ok(!html.includes(attack));assert.ok(html.includes('&lt;img'));for(const v of ['javascript:alert(1)','data:image/svg+xml,x','//evil.test','https://user:pass@evil.test'])assert.equal(safePublicLink(v),'');});
test('documentos estruturados completos sem placeholders, scripts ou player',async()=>{const c=await setup(),r=await resolvePublicRoute('yshorts.site','/f/solar/privacidade',{db:c.db});for(const key of ['privacy','terms','refund']){const text=c.snapshot.documentSet[key];assert.doesNotMatch(text,/PENDENTE|<dominio>|Resend/i);const html=renderLegalHTML(c.snapshot,{...r,document:key});assert.doesNotMatch(html,/<script|public-player|fbevents|<video/i);assert.ok(html.includes('Voltar ao funil'));if(key==='privacy')assert.match(html,/<section id="cookies">/);}assert.match(c.snapshot.documentSet.refund,/7 dias/);assert.match(c.snapshot.documentSet.refund,/não depende de não ter assistido/);});
test('hashes determinísticos e conjuntos isolados por publicação, preparados para D1',async()=>{const a=await generateLegalDocuments(inputs),b=await generateLegalDocuments(inputs);assert.equal(a.contentHash,b.contentHash);assert.match(a.profileHash,/^[a-f0-9]{64}$/);const c=structuredClone(inputs);c.publicPresentation.title='Outro';assert.notEqual(a.contentHash,(await generateLegalDocuments(c)).contentHash);const first=publicationDocumentSet(a,{workspaceId:'main',funnelId:'quiz',version:1}),second=publicationDocumentSet(a,{workspaceId:'main',funnelId:'quiz',version:2});assert.notEqual(first.documentSetId,second.documentSetId);a.privacy='mudou';assert.notEqual(first.privacy,a.privacy);let args;documentSetStatement({prepare(sql){assert.match(sql,/INSERT INTO publication_document_sets/);return {bind(...values){args=values;}};}},first);assert.equal(args[0],first.documentSetId);assert.equal(args[3],1);});
test('Worker GET/HEAD e 404 usam mesmo resolvedor; política plataforma não escolhe anunciante',async()=>{const c=await setup([{hostname:'solar.test',path:'/quiz',funnelId:'quiz'}]);for(const path of ['https://yshorts.site/f/solar','https://yshorts.site/f/solar/termos','https://solar.test/quiz/privacidade','https://yshorts.site/privacidade']){const get=await worker.fetch(new Request(path),{DB:c.db}),head=await worker.fetch(new Request(path,{method:'HEAD'}),{DB:c.db});assert.equal(get.status,200,path);assert.equal(head.status,200,path);assert.equal(await head.text(),'');assert.equal(get.headers.get('Content-Type'),head.headers.get('Content-Type'));if(path==='https://yshorts.site/privacidade')assert.ok(!(await get.text()).includes('Solar Ltda'));}c.pub.enabled=0;assert.equal((await worker.fetch(new Request('https://yshorts.site/f/solar/termos'),{DB:c.db})).status,404);});
test('templates e shell não contêm divulgação proibida; boot preserva SSR',async()=>{for(const file of ['legal-pages.js','public-pages.js','consent.js','consent-server.js','compliance.js','app-source.txt','import-ui-source.txt'])assert.doesNotMatch(await readFile(new URL('../'+file,import.meta.url),'utf8'),/personagem\s+(?:de\s+)?IA\b|(?:conteúdo\s+)?gerad[oa]s?\s+(?:por|com)\s+(?:IA\b|inteligência artificial)|AI-generated|(?:aviso|divulgação)\s+(?:de\s+)?IA\b/i);const source=await readFile(new URL('../app-source.txt',import.meta.url),'utf8');assert.ok(source.includes("if(live)($('#public-player')||$('#app')).innerHTML="));assert.ok(source.includes('Iniciar com som'));});

test('schema é servido como JSON válido, conforme importação de texto do Worker',async()=>{
 const response=await worker.fetch(new Request('https://yshorts.site/funnel-schema.json'),{});
 assert.equal(response.status,200);assert.match(response.headers.get('Content-Type'),/application\/json/);
 assert.deepEqual((await response.json()).properties.version.enum,[1,2]);
});
test('rotas explícitas consultam publicação pelo workspace mesmo com ID local igual',async()=>{
 const {DatabaseSync}=await import('node:sqlite');const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE publications(funnel_id TEXT,workspace_id TEXT,slug TEXT,enabled INTEGER,snapshot TEXT); CREATE TABLE public_routes(hostname TEXT,base_path TEXT,workspace_id TEXT,publication_id TEXT,enabled INTEGER)');
  for(const wid of ['main','conta-a','conta-b']){db.prepare('INSERT INTO publications VALUES(?,?,?,?,?)').run(wid==='main'?'quiz':wid+':quiz',wid,wid,1,JSON.stringify({id:'quiz',name:wid}));db.prepare('INSERT INTO public_routes VALUES(?,?,?,?,?)').run(wid+'.test','/quiz',wid,wid==='main'?'quiz':wid+':quiz',1);}
  const binding={prepare(sql){return {bind(...args){return {async first(){return db.prepare(sql).get(...args)||null;},async all(){return {results:db.prepare(sql).all(...args)};}};}};}};
  for(const wid of ['main','conta-a','conta-b'])for(const suffix of ['','/privacidade']){const route=await resolvePublicRoute(wid+'.test','/quiz'+suffix,{db:binding});assert.equal(route.workspaceId,wid);assert.equal(route.snapshot.name,wid);}
  db.exec("UPDATE public_routes SET publication_id='conta-b:quiz' WHERE workspace_id='conta-a'");
  assert.equal(await resolvePublicRoute('conta-a.test','/quiz',{db:binding}),null);
 }finally{db.close();}
});

test('rodapé sem dados do vendedor mostra marca e links sem parágrafos vazios',async()=>{
 const c=await setup(),r=await resolvePublicRoute('yshorts.site','/f/solar',{db:c.db});
 c.snapshot.advertiserProfile={brandName:'Marca Solar',legalName:' ',cnpj:' ',email:null,whatsapp:'',address:null};
 const footer=renderPublicFunnelHTML(c.snapshot,r).match(/<footer[\s\S]*?<\/footer>/)[0];
 assert.doesNotMatch(footer,/Marca Solar/);assert.match(footer,/Privacidade/);assert.doesNotMatch(footer,/<p>\s*<\/p>|CNPJ|mailto:|wa\.me|undefined|null/);
});


test('fundo reutiliza poster ou frame decodificado, limita capturas e congela com movimento reduzido',async()=>{
 const source=await readFile(new URL('../app-source.txt',import.meta.url),'utf8');
 const body=source.slice(source.indexOf('function createPublicBackdrop('),source.indexOf('// Quiz playback:'));
 let draws=0,now=0;const preference={matches:false};
 const image={hidden:true},canvas={hidden:true,width:32,height:57,getContext:()=>({drawImage(){draws++;}})};
 const root={querySelector:selector=>selector==='img'?image:canvas};
 const create=new Function('matchMedia','performance',body+';return createPublicBackdrop;')(()=>preference,{now:()=>now});
 const video=poster=>({readyState:2,videoWidth:1080,getAttribute:()=>poster,addEventListener(){},removeEventListener(){}});
 const background=create(root),first=video('/media/poster');background.stage(first);
 assert.equal(image.src,'/media/poster');image.onload();assert.equal(image.hidden,false);background.frame(first);assert.equal(draws,0);
 const next=video('');background.stage(next);assert.equal(image.hidden,true);assert.equal(canvas.hidden,false);assert.equal(draws,1);
 background.frame(first,true);background.frame(next);assert.equal(draws,1);
 now=2100;background.frame(next);assert.equal(draws,2);
 preference.matches=true;now=5000;background.frame(next,true);assert.equal(draws,2);
 background.stage(video(''));assert.equal(draws,3);
 background.stage(first);image.onerror();assert.equal(image.hidden,true);assert.equal(canvas.hidden,false);assert.equal(draws,4);
});
test('link Cookies mantém política e só abre preferências com banner ativo',async()=>{
 const c=await setup(),r=await resolvePublicRoute('yshorts.site','/f/solar',{db:c.db});
 for(const value of [undefined,true,false]){const html=renderPublicFunnelHTML({...c.snapshot,cookieBannerEnabled:value},r);assert.ok(html.includes('href="/f/solar/privacidade#cookies"'));assert.equal(html.includes('data-action="cookie-preferences"'),value!==false);}
});

test('tag de head permitida aparece uma vez somente no funil correspondente',async()=>{
 const {snapshot}=await setup(),route={hostname:'yshorts.site',basePath:'/f/solar',document:'privacy'};
 const tag='<script async src="https://adpulse.fluxomental.shop/api/track.js?key=NFax0XP4wIrJbtdbFu49AjNP9vO0Dbjs"></script>';
 const allowed={...snapshot,id:'c4bdfe8d-ca9c-4482-8217-d3c8d296163a'},html=renderPublicFunnelHTML(allowed,route);
 assert.equal(html.split(tag).length-1,1);
 assert.ok(html.includes('<link rel="stylesheet" href="/visual-engine.css">'+tag+'</head>'));
 for(const id of ['outro','toString','__proto__'])assert.doesNotMatch(renderPublicFunnelHTML({...snapshot,id},route),/adpulse/);
 assert.equal(html.replace(tag,''),renderPublicFunnelHTML(snapshot,route));
 for(const document of ['privacy','terms','refund'])assert.doesNotMatch(renderLegalHTML(allowed,{...route,document}),/adpulse/);
 assert.doesNotMatch(renderPlatformPrivacy(),/adpulse/);
});
