import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {exampleFunnelManifest,planFunnelImport,exportFunnelManifest} from '../funnel-import.js';
import {planMigration} from '../scripts/migrate-compliance-funnels.mjs';
import {syncSources} from '../scripts/sync-sources.mjs';
const options={allowPendingMedia:true,allowDraftGraph:true};
test('fontes sincronizadas',async()=>syncSources({check:true}));
test('v1 mantém identidade herdada e cria rascunho',()=>{
 const m=exampleFunnelManifest();m.version=1;for(const k of ['advertiserProfile','advertiserOverride','compliance','publicPresentation'])delete m.funnel[k];
 const p=planFunnelImport(m,[],[],false,options);assert.equal(p.ok,true,JSON.stringify(p.issues));assert.deepEqual(p.funnel.advertiserOverride,{});assert.equal(p.funnel.published,null);
});
test('v2 e round-trip preservam perfil portátil e logo sem aprovação',()=>{
 const m=exampleFunnelManifest();m.funnel.advertiserOverride.logo='@logo';m.funnel.advertiserProfile.logo='@logo';m.media.push({id:'logo',kind:'image',source:{url:'https://marca.example/logo.svg'}});
 const p=planFunnelImport(m,[],[],false,options);assert.equal(p.ok,true,JSON.stringify(p.issues));
 p.funnel.compliance.legalReview={documentHash:'segredo',reviewedAt:'hoje'};p.funnel.token='segredo';
 const out=exportFunnelManifest(p.funnel,p.media,[],{legalName:'Outro workspace'});
 assert.equal(out.version,2);assert.equal(out.funnel.advertiserProfile.legalName,'EMPRESA FICTÍCIA — PENDENTE');assert.match(out.funnel.advertiserProfile.logo,/^@/);assert.ok(!JSON.stringify(out).includes('segredo'));
 const again=planFunnelImport(out,[],[],false,options);assert.equal(again.ok,true,JSON.stringify(again.issues));assert.equal(again.funnel.advertiserOverride.logo,'https://marca.example/logo.svg');assert.equal(again.funnel.compliance.legalReview,null);
});
test('migração local bloqueia pendências e é idempotente com revisão condicionada',async()=>{
 const w=JSON.parse(await readFile(new URL('./fixtures/compliance-workspace.json',import.meta.url))),c=JSON.parse(await readFile(new URL('../scripts/compliance-funnels.config.json',import.meta.url)));
 await assert.rejects(planMigration(w,c),/Pendências/);
 const p=await planMigration(w,c,{allowPending:true});assert.equal(p.pending,true);assert.match(p.sql,/WHERE id='main' AND revision=12/);assert.ok(!p.sql.includes('UPDATE publications'));
 assert.deepEqual(p.state.funnels.map(f=>[f.name,f.slug,f.published]),w.state.funnels.map(f=>[f.name,f.slug,f.published]));
 for(const patch of c.funnels)assert.equal(p.state.funnels.find(f=>f.id===patch.id).compliance.refund.requestInstructions,patch.compliance.refund.requestInstructions);
 const second=await planMigration({...w,state:p.state},c,{allowPending:true});assert.equal(second.changed,false);
 const wrong=structuredClone(w);wrong.state.funnels[0].slug='outro';await assert.rejects(planMigration(wrong,c,{allowPending:true}),/slug/);
});
test('importação valida banner de cookies e exportação preserva a opção',()=>{
 for(const value of [undefined,true,false]){const m=exampleFunnelManifest();if(value!==undefined)m.funnel.cookieBannerEnabled=value;const p=planFunnelImport(m,[],[],false,options);assert.equal(p.ok,true,JSON.stringify(p.issues));assert.equal(p.funnel.cookieBannerEnabled,value!==false);assert.equal(exportFunnelManifest(p.funnel,p.media,[]).funnel.cookieBannerEnabled,value!==false);}
 for(const value of [null,'false',0,{},[]]){const m=exampleFunnelManifest();m.funnel.cookieBannerEnabled=value;const p=planFunnelImport(m,[],[],false,options);assert.equal(p.ok,false);assert.ok(p.issues.some(i=>i.path==='funnel.cookieBannerEnabled'));}
});
test('fonte pública bloqueia consentimento e mantém navegação quando banner está desligado',async()=>{
 const source=await readFile(new URL('../app-source.txt',import.meta.url),'utf8');
 assert.ok(source.includes("publicConsent=s.cookieBannerEnabled===false?{data:{state:'unknown'},canTrack(){return false;}}:mountConsent("));
 assert.ok(source.includes("if(control.dataset.action==='cookie-preferences'&&publicSession?.snapshot.cookieBannerEnabled===false)return;e.preventDefault();"));
 assert.ok(source.includes("case'cookie-preferences':{if(publicSession?.snapshot.cookieBannerEnabled===false)break;window.dispatchEvent"));
});
