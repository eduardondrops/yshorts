import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker.js';
const source=await readFile(new URL('../results-dashboard-source.txt',import.meta.url),'utf8');
const {periodRange,dashboardModel,createResultsDashboard}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const funnel={id:'caixinhas',name:'Caixinhas',graph:{startId:'start',nodes:[
 {id:'start',title:'Começar',choices:[{target:'gift'},{target:'maker'}]},
 {id:'gift',title:'Para quem você quer preparar?',choices:[{target:'ten',label:'R$ 10'}]},
 {id:'maker',title:'Você já faz lembrancinhas?',choices:[{target:'fifteen',label:'R$ 14,90'}]},
 {id:'ten',title:'Oferta R$ 10',kind:'offer',checkoutUrl:'https://pulsefy.shop/c/qkntu03?hidden=1'},
 {id:'fifteen',title:'Oferta R$ 14,90',kind:'offer',checkoutUrl:'https://pulsefy.shop/c/dgn80vx'}]}};
const sec=s=>Date.parse(s)/1000;
function fixture(){
 const db=new DatabaseSync(':memory:'),queries=[];
 db.exec('CREATE TABLE visitor_sessions(id TEXT PRIMARY KEY,workspace_id TEXT); CREATE TABLE events(id TEXT,session_id TEXT,funnel_id TEXT,step_id TEXT,type TEXT,utm TEXT,received_at INTEGER)');
 let counter=0;
 function event(session,type,step,time,internal=false,utm={}){db.prepare('INSERT OR IGNORE INTO visitor_sessions VALUES (?,?)').run(session,session==='foreign'?'elsewhere':'main');db.prepare('INSERT INTO events VALUES (?,?,?,?,?,?,?)').run(String(++counter),session,funnel.id,step,type,JSON.stringify(internal?{internal:true}:utm),sec(time));}
 function visit(id,path,time,internal=false){event(id,'funnel_view',null,time,internal);for(const node of path)event(id,'step_view',node,time,internal);}
 visit('a',['start','gift','ten'],'2026-11-12T00:00:00Z'); // 21h of previous SP day
 event('a','checkout_click','ten','2026-11-12T03:01:00Z');
 event('a','checkout_click','ten','2026-11-12T03:02:00Z');
 event('a','choice_selected','gift','2026-11-12T03:00:00Z',false,{utm_source:'meta',utm_campaign:'natal'});
 visit('b',['start','maker','fifteen'],'2026-11-12T03:00:00Z');
 event('b','checkout_click','fifteen','2026-11-12T03:03:00Z');
 visit('c',['start'],'2026-11-12T02:59:59Z');
 visit('internal',['start','gift','ten'],'2026-11-12T03:00:00Z',true);
 event('internal','checkout_click','ten','2026-11-12T03:04:00Z',true);
 visit('foreign',['start','gift','ten'],'2026-11-12T03:00:00Z');
 const env={DB:{prepare(sql){const args=[];return {bind(...a){args.push(...a);return this;},async first(){if(sql.includes('admin_sessions'))return {user_id:null};if(sql.includes('FROM workspace'))return {data:JSON.stringify({funnels:[funnel]}),revision:1};return null;},async all(){queries.push(sql);return {results:db.prepare(sql).all(...args)};}};}}};
 async function get(params='',auth=true){const r=await worker.fetch(new Request('https://panel.test/api/admin/metrics/dashboard?funnelId='+ (params==='missing'?'missing':'caixinhas')+(params==='missing'?'':params),{headers:auth?{Cookie:'ys_session='+'a'.repeat(64)}:{}}),env);return {status:r.status,data:await r.json()};}
 return {db,queries,get,event};
}
test('SP: midnight is 03 UTC; 00 UTC still previous day; inclusive date bounds',()=>{
 assert.deepEqual(periodRange('today',Date.parse('2026-11-12T00:00:00Z')),{from:sec('2026-11-11T03:00:00Z'),to:sec('2026-11-12T00:00:00Z')+1});
 const now=Date.parse('2026-11-12T10:00:00Z');assert.equal(periodRange('today',now).from,sec('2026-11-12T03:00:00Z'));
 assert.deepEqual(periodRange('yesterday',now),{from:sec('2026-11-11T03:00:00Z'),to:sec('2026-11-12T03:00:00Z')});
 assert.equal(periodRange('7d',now).from,sec('2026-11-06T03:00:00Z'));assert.equal(periodRange('30d',now).from,sec('2026-10-14T03:00:00Z'));assert.equal(periodRange('all',now).from,0);
 assert.deepEqual(periodRange('custom',now,'2026-11-11','2026-11-12'),{from:sec('2026-11-11T03:00:00Z'),to:sec('2026-11-13T03:00:00Z')});assert.throws(()=>periodRange('custom',now,'2026-02-30','2026-03-01'));assert.throws(()=>periodRange('custom',now,'2026-11-12','2026-11-11'));
});
test('SQLite admin: unique visitors, split loss, two offers, UTM and workspace isolation',async()=>{
 const f=fixture();try{const {status,data:d}=await f.get();assert.equal(status,200,JSON.stringify(d));assert.equal(d.excludedInternal,1);assert.deepEqual(d.totals,{entry:3,progressed:2,offered:2,clicks:2,progressedClicks:2,offeredClicks:2,clickEvents:3});
 assert.deepEqual(d.daily.map(n=>[n.day,n.entry,n.progressed,n.clicks]),[['2026-11-11',2,1,0],['2026-11-12',1,1,2]]);assert.equal(d.sources[0].source,'meta');assert.equal(d.sources[0].sessions,1);
 const a=dashboardModel(funnel,d);assert.deepEqual(a.steps.map(n=>n.id),['start','gift','maker','ten','fifteen']);assert.equal(a.steps[1].parents[0].branch,true);assert.equal(a.drop.parent.id,'start');assert.equal(a.drop.lost,1);assert.equal(a.drop.pct,33.3);assert.deepEqual(a.offers.map(n=>n.clicks),[1,1]);assert.equal(a.offers[0].url,'pulsefy.shop/c/qkntu03');assert.equal(a.offers[0].choiceLabels,'R$ 10');assert.equal(a.offers[0].viewedClicks,1);assert.equal(a.offers[0].entryClicks,1);assert.ok(f.queries.every(sql=>/^(WITH|SELECT)/.test(sql)));assert.ok(f.queries.every(sql=>!/(INSERT|UPDATE|DELETE|ALTER|CREATE)\s/i.test(sql)));
 }finally{f.db.close();}
});
test('SQLite admin: internal toggle, range boundaries and click history before range',async()=>{
 const f=fixture();try{const included=(await f.get('&internal=1')).data;assert.equal(included.totals.entry,4);assert.equal(included.excludedInternal,1);
 const d=(await f.get('&from='+sec('2026-11-12T03:00:00Z')+'&to='+sec('2026-11-13T03:00:00Z'))).data;assert.equal(d.totals.entry,1);assert.equal(d.totals.clicks,1);assert.equal(d.totals.clickEvents,3);assert.equal(d.offerConversions.find(n=>n.step_id==='ten').viewedClicks,0);
 const a=d.clicks.find(n=>n.step_id==='ten');assert.equal(a.steps,3);assert.equal(a.entered_at,sec('2026-11-12T00:00:00Z'));assert.deepEqual(JSON.parse(a.path),['start','gift','ten']);assert.equal(a.received_at-a.entered_at,10920);
 }finally{f.db.close();}
});
test('SQLite admin: pagination of individual clicks (not unique sessions)',async()=>{
 const f=fixture();try{for(let i=0;i<55;i++)f.event('a','checkout_click','ten','2026-11-12T04:00:00Z');const first=(await f.get()).data,second=(await f.get('&page=1')).data;assert.equal(first.clicks.length,50);assert.equal(second.clicks.length,8);assert.equal(first.totals.clicks,2);assert.equal(new Set([...first.clicks,...second.clicks].map(n=>n.id)).size,58);}finally{f.db.close();}
});
test('admin: authentication, invalid filters and unknown funnel',async()=>{
 const f=fixture();try{assert.equal((await f.get('',false)).status,401);for(const query of ['&from=-1','&to=abc','&from=2&to=1','&page=1.5','&page=9007199254740992'])assert.equal((await f.get(query)).status,422);assert.equal((await f.get('missing')).status,404);
 }finally{f.db.close();}
});
test('module boundary: dashboard loaded only inside factory invocation, no public preload',async()=>{
 const legacy=await readFile(new URL('../funnel-results-source.txt',import.meta.url),'utf8'),publicPage=await readFile(new URL('../public-pages.js',import.meta.url),'utf8');assert.ok(legacy.includes("dashboard??=import('/results-dashboard.js')"));assert.ok(!publicPage.includes('results-dashboard'));assert.ok(source.includes('Origem não registrada para visitantes sem consentimento'));assert.ok(source.includes('Compras confirmadas: não integradas'));
});

test('SQLite admin: empty period stays zero and absent consent sources stay empty',async()=>{const f=fixture();try{const {data:d}=await f.get('&from='+sec('2026-12-01T03:00:00Z'));assert.equal(d.totals.entry,0);assert.equal(d.totals.clicks,0);assert.deepEqual(d.sources,[]);assert.deepEqual(d.clicks,[]);const model=dashboardModel(funnel,d);assert.equal(model.steps[0].count,0);assert.equal(model.drop.pct,0);}finally{f.db.close();}});

test('dashboard render: escaped labels, accessible numbers and no checkout querystring',async()=>{
 const f=fixture();try{
  const d=(await f.get()).data;d.sources=[];
  const fields={
   '[data-results-status]':{textContent:''},'[data-results-content]':{innerHTML:''},'[data-range]':{textContent:''},
   '[name=from]':{value:''},'[name=to]':{value:''},'[name=internal]':{checked:false}
  };
  const root={dataset:{period:'all',page:'0'},isConnected:true,querySelector:key=>fields[key],querySelectorAll:()=>[]};
  const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  const ui=createResultsDashboard({api:async url=>{assert.ok(url.startsWith('/api/admin/metrics/dashboard?'));return d;},escape,button:()=>''});
  await ui.load(root,{...funnel,graph:{...funnel.graph,nodes:funnel.graph.nodes.map(n=>n.id==='gift'?{...n,title:'<script>unsafe</script>'}:n)}});
  const html=fields['[data-results-content]'].innerHTML;
  assert.equal(fields['[data-results-status]'].textContent,'Resultados atualizados.');assert.ok(fields['[data-range]'].textContent.includes('horário de São Paulo'));
  assert.ok(html.includes('aria-label='));assert.ok(html.includes('3 entradas'));assert.ok(html.includes('&lt;script>unsafe&lt;/script>'));assert.ok(!html.includes('<script>'));assert.ok(!html.includes('hidden=1'));
  assert.ok(html.includes('Origem não registrada para visitantes sem consentimento (eventos básicos não guardam UTM)'));assert.ok(html.includes('Compras confirmadas: não integradas'));assert.ok(html.includes('Amostra pequena'));assert.ok(html.includes('12/11/2026, 00:03:00'));assert.ok(html.includes('Página 1'));
 }finally{f.db.close();}
});
