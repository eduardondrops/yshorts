import test from 'node:test';
import assert from 'node:assert/strict';
import {appendCheckoutAttribution,safeCheckoutURL,resolveCheckout,checkoutDestination,validateCheckoutOffers} from '../checkout.js';
import {validateGraph,publishFunnel} from '../model.js';
import {syncSources} from '../scripts/sync-sources.mjs';
const offer=(id,checkoutUrl='')=>({id,checkoutUrl,kind:'offer',title:'Oferta',mediaId:'video',cta:'Comprar',choices:[]});
const graph=(...nodes)=>({startId:nodes[0]?.id,nodes});
const media=[{id:'video'}];
test('fontes do servidor e navegador são idênticas',async()=>{await syncSources({check:true});});
test('todas as ofertas vazias geram pendências estruturadas',()=>{
 const g=graph(offer('a'),offer('b'));
 assert.deepEqual(validateCheckoutOffers(g),g.nodes.map((n,i)=>({code:'CHECKOUT_MISSING',severity:'error',scope:'node',nodeId:n.id,path:`graph.nodes[${i}].checkoutUrl`,message:resolveCheckout(n,g).message,action:'open-node'})));
});
test('URL única é herdada e duplicatas não criam ambiguidade',()=>{
 const g=graph(offer('a'),offer('b','https://checkout.example/p'),offer('c','https://checkout.example/p'));
 assert.deepEqual(resolveCheckout(g.nodes[0],g),{ok:true,url:'https://checkout.example/p',source:'shared'});
 assert.deepEqual(validateCheckoutOffers(g),[]);
});
test('múltiplas URLs exigem escolha na oferta vazia',()=>{
 const g=graph(offer('a'),offer('b','https://a.example'),offer('c','https://b.example'));
 assert.equal(resolveCheckout(g.nodes[0],g).code,'CHECKOUT_AMBIGUOUS');
 assert.equal(resolveCheckout(g.nodes[1],g).source,'stage');
});
test('URL própria inválida não usa fallback e não impede herança da única válida',()=>{
 const g=graph(offer('a','inválida'),offer('b','https://checkout.example'),offer('c'));
 assert.equal(resolveCheckout(g.nodes[0],g).code,'CHECKOUT_INVALID');
 assert.equal(resolveCheckout(g.nodes[2],g).source,'shared');
 assert.deepEqual(validateCheckoutOffers(g).map(i=>i.nodeId),['a']);
});
for(const raw of ['http://checkout.example','javascript:alert(1)','https://user:pass@checkout.example','https://user@checkout.example','https://checkout.example/a b','https://checkout.example/\npath','inválida',42,'   ']){
 test(`rejeita endereço inválido: ${JSON.stringify(raw)}`,()=>{
  assert.equal(safeCheckoutURL(raw),'');
  const n=offer('a',raw);assert.equal(resolveCheckout(n,graph(n,offer('b','https://ok.example'))).code,'CHECKOUT_INVALID');
 });
}
test('aceita HTTPS e preserva query, fragmento, UTMs e ys_sid existentes',()=>{
 const n=offer('a','https://checkout.example/p?product=1&utm_source=antiga&ys_sid=sessao#oferta');
 const result=checkoutDestination(n,graph(n),{utm_source:'campanha',utm_campaign:'ação & vídeo',utm_term:'x'.repeat(200),unknown:'ignorar'});
 const url=new URL(result.url);
 assert.equal(url.searchParams.get('product'),'1');assert.equal(url.searchParams.get('ys_sid'),'sessao');
 assert.equal(url.searchParams.get('utm_source'),'campanha');assert.equal(url.searchParams.get('utm_campaign'),'ação & vídeo');
 assert.equal(url.searchParams.get('utm_term').length,150);assert.equal(url.searchParams.has('unknown'),false);assert.equal(url.hash,'#oferta');
});
test('destino mantém erro sem navegar',()=>{
 const n=offer('a');assert.equal(checkoutDestination(n,graph(n)).code,'CHECKOUT_MISSING');
});
test('validação usada na publicação bloqueia checkout vazio e aceita herdado',()=>{
 const n=offer('a');const g=graph(n);
 assert.equal(validateGraph(g,media)[0].code,'CHECKOUT_MISSING');
 assert.equal(publishFunnel({graph:g},media).ok,false);
 n.checkoutUrl='https://checkout.example';assert.equal(publishFunnel({graph:g},media).ok,true);
});
test('publish retorna 422 antes de qualquer gravação, mesmo sem passar pelo painel',async()=>{
 await import('./loader.mjs');
 const {publish}=await import('../worker.js');
 const state={funnels:[{id:'funil',graph:graph(offer('a'))}],media:[]};
 let writes=0;
 const env={DB:{prepare(sql){return {bind(){return this;},async first(){return {data:JSON.stringify(state),revision:1};},async all(){return {results:[]};},async run(){writes++;throw Error('Gravação indevida');}};}}};
 const response=await publish(new Request('https://painel.example/api/admin/publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({funnelId:'funil',revision:1})}),env);
 assert.equal(response.status,422);const data=await response.json();
 const issue=data.error.issues.find(i=>i.code==='CHECKOUT_MISSING');assert.equal(issue.action,'open-node');assert.equal(issue.path,'graph.nodes[0].checkoutUrl');assert.equal(writes,0);
});

const attributionFunnel='c4bdfe8d-ca9c-4482-8217-d3c8d296163a';
const attributionBase='https://pulsefy.shop/c/qkntu03?utm_campaign=natal_2026_conversa_v2&utm_content=caixinhas_10';
const attributionOptions={funnelId:attributionFunnel,sessionId:'ABCDEF12-1234-5678-9012-123456789012'};
test('atribuição fica restrita ao id explícito do Caixinhas V2',()=>{
 for(const funnelId of [undefined,'thor','helena',attributionFunnel.toUpperCase()])assert.equal(appendCheckoutAttribution(attributionBase,{...attributionOptions,funnelId,search:'?utm_source=fb'}),attributionBase);
 assert.equal(appendCheckoutAttribution(attributionBase,attributionOptions),attributionBase+'&src=yshorts&sck=abcdef12');
});
test('atribuição mantém prefixo, destino e valores existentes sem duplicar nomes',()=>{
 for(const base of [attributionBase,attributionBase.replace('qkntu03','dgn80vx'),attributionBase+'&src=original&sck=original&x=a%20b&x=~']){
  const result=appendCheckoutAttribution(base,{...attributionOptions,search:'?utm_source=fb&utm_campaign=outra&fbclid=ABC'}),url=new URL(result),original=new URL(base);
  assert.ok(result.startsWith(base+'&'));assert.equal(url.protocol,original.protocol);assert.equal(url.host,original.host);assert.equal(url.pathname,original.pathname);
  assert.deepEqual(url.searchParams.getAll('utm_campaign'),['natal_2026_conversa_v2']);assert.equal(url.searchParams.get('utm_source'),'fb');assert.equal(url.searchParams.get('fbclid'),'ABC');
  for(const key of ['src','sck'])assert.deepEqual(url.searchParams.getAll(key),[original.searchParams.get(key)||(key==='src'?'yshorts':'abcdef12')]);
 }
 assert.equal(appendCheckoutAttribution(attributionBase+'&src=original&sck=original',attributionOptions),attributionBase+'&src=original&sck=original');
});
test('atribuição limita valores, ignora vazios e outros campos, sem dupla codificação',()=>{
 const search=new URLSearchParams({utm_source:'ação & vídeo',utm_medium:'m'.repeat(200),utm_campaign:'c'.repeat(200),utm_content:'',utm_term:'t'.repeat(200),fbclid:'f'.repeat(600),email:'private@example.test'});
 const url=new URL(appendCheckoutAttribution('https://pulsefy.shop/c/dgn80vx',{...attributionOptions,search}));
 assert.equal(url.searchParams.get('utm_source'),'ação & vídeo');
 for(const key of ['utm_medium','utm_campaign','utm_term'])assert.equal(url.searchParams.get(key).length,150);
 assert.equal(url.searchParams.get('fbclid').length,500);assert.equal(url.searchParams.has('utm_content'),false);assert.equal(url.searchParams.has('email'),false);
 for(const sessionId of [undefined,null,'','1234567','xyz12345','-abcdef12']){
  const result=new URL(appendCheckoutAttribution(attributionBase,{...attributionOptions,sessionId}));assert.equal(result.searchParams.has('sck'),false);assert.equal(result.searchParams.get('src'),'yshorts');
 }
});
test('atribuição preserva fragmento e bytes da query original',()=>{
 assert.equal(appendCheckoutAttribution('https://pulsefy.shop/c/qkntu03?x=a%20b#offer',attributionOptions),'https://pulsefy.shop/c/qkntu03?x=a%20b&src=yshorts&sck=abcdef12#offer');
});
