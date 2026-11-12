import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {PUBLIC_MODULES,renderPublicFunnelHTML,renderLegalHTML,renderPlatformPrivacy} from '../public-pages.js';
import './loader.mjs';
const {default:worker}=await import('../worker.js');
const read=file=>readFile(new URL('../'+file,import.meta.url),'utf8');
const app=await read('app-source.txt'),workerSource=await read('worker.js');
const snapshot={name:'Quiz',logo:'/media/logo',advertiserProfile:{brandName:'Marca'},documentSet:{privacy:'Privacidade\n\nDados\nTexto',templateVersion:1,documentSetId:'doc'}};
const route={hostname:'example.test',basePath:'/quiz',document:'privacy'};
const html=renderPublicFunnelHTML(snapshot,route);
test('modulepreload cobre exatamente o grafo transitivo servido pelo Worker',async()=>{
 const bindings=new Map([...workerSource.matchAll(/import (\w+) from '([^']+)'/g)].map(m=>[m[1],m[2]]));
 const served=new Map([...workerSource.matchAll(/'([^']+\.js)':\[(\w+),'text\/javascript'\]/g)].map(m=>[m[1],bindings.get(m[2])]));
 const found=new Set();
 async function visit(path){if(found.has(path))return;found.add(path);assert.ok(served.has(path),path);const source=await read(served.get(path));for(const m of source.matchAll(/(?:from\s*|import\s*)['"](\.\/[^'"]+)['"]/g))await visit(new URL(m[1],'https://local'+path).pathname);}
 await visit('/app.js');assert.deepEqual([...PUBLIC_MODULES].sort(),[...found].sort());assert.equal(new Set(PUBLIC_MODULES).size,PUBLIC_MODULES.length);
 assert.deepEqual([...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m=>m[1]).sort(),[...found].sort());
});
test('fontes antecipadas preservam URL exata do import e favicon é servido',async()=>{
 const font=(await read('style.css')).match(/@import url\(['"]([^'"]+)['"]\)/)[1];
 assert.ok(html.includes('<link rel="preload" as="style" href="'+font+'">'));
 assert.ok(html.includes('<link rel="preconnect" href="https://fonts.googleapis.com">'));
 assert.ok(html.includes('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'));
 assert.ok(html.includes('<link rel="icon" href="/favicon.svg" type="image/svg+xml">'));
 const response=await worker.fetch(new Request('https://local/favicon.svg'),{});assert.equal(response.status,200);assert.match(response.headers.get('Content-Type'),/image\/svg\+xml/);assert.equal(await response.text(),await read('favicon.svg'));
});
test('sessão inicia no HTML apenas do funil e logo mantém dimensões',async()=>{
 let calls=0;const pending=Promise.resolve(new Response('{}'));const context={window:{},location:{pathname:'/quiz'},fetch(path,options){calls++;assert.equal(path,'/api/public/sessions');assert.equal(options.method,'POST');assert.equal(options.credentials,'same-origin');assert.equal(options.headers['Content-Type'],'application/json');assert.deepEqual(JSON.parse(options.body),{path:'/quiz'});return pending;}};
 vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],context);assert.equal(calls,1);assert.equal(context.window.__YSHORTS__.session,pending);
 for(const legal of [renderLegalHTML(snapshot,route),renderPlatformPrivacy()])assert.doesNotMatch(legal,/modulepreload|__YSHORTS__|api\/public\/sessions|fonts\.googleapis\.com/);
 assert.match(html,/<img src="data:image\/gif;base64,[^"]+" data-src="\/media\/logo" decoding="async" width="30" height="30" alt="Marca">/);
 assert.match(app,/delete window\.__YSHORTS__\.session/);assert.match(app,/pending\?await pending\.then/);assert.match(app,/setTimeout\(reveal,2500\)/);assert.match(app,/catch\(e\)\{revealLogo\(\)/);
});
test('assets de texto têm ETag SHA-256 forte, revalidação 304 e HEAD sem corpo',async()=>{
 for(const path of ['/app.js','/style.css','/legal-pages.js','/favicon.svg']){
 const response=await worker.fetch(new Request('https://local'+path),{}),body=await response.text(),etag=response.headers.get('ETag');
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body))),v=>v.toString(16).padStart(2,'0')).join('').slice(0,32);
 assert.equal(etag,'"'+hash+'"');assert.equal(response.headers.get('Cache-Control'),'no-cache');
 for(const value of [etag,'"other", '+etag]){const cached=await worker.fetch(new Request('https://local'+path,{headers:{'If-None-Match':value}}),{});assert.equal(cached.status,304);assert.equal(await cached.text(),'');assert.equal(cached.headers.get('ETag'),etag);assert.equal(cached.headers.get('Cache-Control'),'no-cache');}
 const fresh=await worker.fetch(new Request('https://local'+path,{headers:{'If-None-Match':'"other"'}}),{});assert.equal(fresh.status,200);
 const head=await worker.fetch(new Request('https://local'+path,{method:'HEAD'}),{});assert.equal(await head.text(),'');assert.equal(head.headers.get('ETag'),etag);
 }
});
test('checkout preserva ordem de analytics, evita toque duplo e restaura no pageshow',()=>{
 const source=app.slice(app.indexOf('function checkout(){'),app.indexOf('async function blobDb'));
 const events=[],button={getClientRects:()=>[{}],classList:{add:value=>events.push(value)},setAttribute:(name,value)=>events.push([name,value])};
 const context={player:{decision:{checkout:true},node:{id:'offer'},graph:{},live:true},publicMode:true,currentUTM:{},publicSession:null,appendCheckoutAttribution:url=>url,checkoutDestination:()=>({ok:true,url:'https://checkout.test/path?q=1'}),document:{querySelectorAll:()=>[button]},track:type=>events.push(type),basicTrack:type=>events.push(type),location:{assign:url=>events.push(url)}};
 vm.runInNewContext(source,context);context.checkout();context.checkout();assert.deepEqual(events.slice(-3),['checkout_attempt','checkout_click','https://checkout.test/path?q=1']);assert.equal(events.filter(e=>e==='checkout_attempt').length,1);assert.equal(context.player.navigatingToCheckout,true);assert.ok(events.includes('is-navigating'));
 assert.match(app,/pageshow'.*navigatingToCheckout=false/);assert.match(app,/button\.removeAttribute\('aria-busy'\)/);
});
test('preconnect de checkout insere apenas origem uma vez, sem buscar documento',()=>{
 const source=app.slice(app.indexOf('const checkoutOrigins='),app.indexOf("window.addEventListener('pageshow'"));
 const links=[];const context={publicMode:true,player:{live:true,node:{},graph:{}},currentUTM:{},URL,checkoutDestination:()=>({ok:true,url:'https://checkout.test:8443/path?secret=1#offer'}),document:{createElement:()=>({}),head:{append:link=>links.push(link)}}};
 vm.runInNewContext(source,context);context.preconnectCheckout();context.preconnectCheckout();assert.deepEqual(links.map(l=>[l.rel,l.href]),[['preconnect','https://checkout.test:8443'],['dns-prefetch','https://checkout.test:8443']]);assert.doesNotMatch(source,/fetch\(|prerender|['"]prefetch['"]/);
 assert.match(app,/if\(n.kind==='offer'\|\|p.decision.checkout\)preconnectCheckout\(\)/);assert.match(app,/if\(next.checkout\)preconnectCheckout\(\)/);
});
test('boot consome sessão antecipada uma vez e mantém erro HTTP e fallback',async()=>{
 const boot=app.slice(app.indexOf('async function bootPublic(){'),app.indexOf('async function loadMetrics'));
 const make=(session)=>{let fallback=0,revealed=0;const root={innerHTML:''};const context={window:{__YSHORTS__:{session}},location:{pathname:'/quiz'},deferPublicLogo:()=>()=>revealed++,$:()=>root,esc:value=>value,basicTrack:()=>{},mountConsent:()=>({}),startPlayer:async()=>{},api:async()=>{fallback++;return {snapshot:{id:'quiz',media:[],graph:{},cookieBannerEnabled:false}};}};vm.runInNewContext(boot,context);return {context,root,fallback:()=>fallback,revealed:()=>revealed};};
 const good=make(Promise.resolve(new Response(JSON.stringify({snapshot:{id:'quiz',media:[],graph:{},cookieBannerEnabled:false}}))));await good.context.bootPublic();assert.equal(good.fallback(),0);assert.equal('session' in good.context.window.__YSHORTS__,false);await good.context.bootPublic();assert.equal(good.fallback(),1);
 for(const body of [{error:{message:'Falha original'}},{}]){const bad=make(Promise.resolve(new Response(JSON.stringify(body),{status:422})));await bad.context.bootPublic();assert.equal(bad.fallback(),0);assert.equal(bad.revealed(),1);assert.ok(bad.root.innerHTML.includes(body.error?.message||'Não foi possível concluir.'));}
});
test('logo revela no primeiro vídeo ou timeout, removendo listeners e timer',()=>{
 const source=app.slice(app.indexOf('function deferPublicLogo(){'),app.indexOf('async function bootPublic(){'));
 for(const trigger of ['canplay','playing','timeout','failure']){
 const listeners=new Map(),logo={dataset:{src:'/media/logo'},removeAttribute(name){assert.equal(name,'data-src');delete this.dataset.src;}},cleared=[];let timeout;
 const context={document:{addEventListener:(name,fn,capture)=>{assert.equal(capture,true);listeners.set(name,fn);},removeEventListener:name=>listeners.delete(name),querySelectorAll:()=>logo.dataset.src?[logo]:[]},setTimeout:(fn,ms)=>{assert.equal(ms,2500);timeout=fn;return 1;},clearTimeout:id=>cleared.push(id)};
 vm.runInNewContext(source,context);const reveal=context.deferPublicLogo();if(trigger==='timeout')timeout();else if(trigger==='failure')reveal();else{listeners.get(trigger)({target:{tagName:'IMG'}});assert.equal(logo.src,undefined);listeners.get(trigger)({target:{tagName:'VIDEO'}});}
 assert.equal(logo.src,'/media/logo');assert.equal(listeners.size,0);assert.deepEqual(cleared,[1]);
 }
});

test('checkout chama atribuição somente público/live com sessão do D1 e busca da visita',()=>{
 const source=app.slice(app.indexOf('function checkout(){'),app.indexOf('async function blobDb'));
 for(const publicMode of [false,true])for(const live of [false,true]){
  const calls=[],navigations=[],events=[];
  const context={publicMode,player:{decision:{checkout:true},node:{id:'offer'},graph:{},live,sessionId:'local-player-id'},publicSession:{sessionId:'abcdef12-d1',snapshot:{id:'c4bdfe8d-ca9c-4482-8217-d3c8d296163a'}},currentUTM:{},checkoutDestination:()=>({ok:true,url:'https://pulsefy.shop/c/qkntu03'}),appendCheckoutAttribution:(url,options)=>{calls.push({url,...options});return url+'?src=yshorts';},document:{querySelectorAll:()=>[],createElement:()=>({click(){},remove(){}})},activeDialog:{append(){}},track:(...args)=>events.push(args),basicTrack:(...args)=>events.push(args),location:{search:'?utm_source=fb&fbclid=ABC',assign:url=>navigations.push(url)}};
  vm.runInNewContext(source,context);context.checkout();
  assert.equal(calls.length,publicMode&&live?1:0);
  if(publicMode&&live){assert.equal(calls[0].sessionId,'abcdef12-d1');assert.equal(calls[0].funnelId,context.publicSession.snapshot.id);assert.equal(calls[0].search,context.location.search);assert.equal(navigations[0],'https://pulsefy.shop/c/qkntu03?src=yshorts');}
  else if(publicMode||live)assert.equal(navigations[0],'https://pulsefy.shop/c/qkntu03');
  if(publicMode||live){assert.equal(events[1][0],'checkout_click');assert.equal(events[1][1],'offer');}
 }
});
