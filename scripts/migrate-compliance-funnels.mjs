import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {buildPublicationDocuments,validatePublication,validateComplianceFormat} from '../compliance.js';
export async function planMigration(workspace,config,{allowPending=false}={}){
 if(workspace.id!=='main'||!Number.isSafeInteger(workspace.revision)||workspace.revision<1)throw Error('Informe workspace main e revisão positiva.');
 const original=workspace.state||JSON.parse(workspace.data),state=structuredClone(original);
 if(!Array.isArray(state.funnels))throw Error('Estado do workspace inválido.');
 state.advertiserProfile={...state.advertiserProfile,...config.advertiserProfile};
 const validations=[];
 for(const patch of config.funnels){
  const f=state.funnels.find(f=>f.id===patch.id);if(!f||f.slug!==patch.slug)throw Error('Funil ausente ou slug divergente: '+patch.id);
  const before=JSON.stringify(f);
  f.advertiserOverride={...f.advertiserOverride,...patch.advertiserOverride};f.publicPresentation=structuredClone(patch.publicPresentation);
  f.compliance={...f.compliance,...structuredClone(patch.compliance),refund:{...f.compliance?.refund,...patch.compliance.refund},legalReview:null};
  for(const [id,url] of Object.entries(patch.offers)){const n=f.graph.nodes.find(n=>n.id===id&&n.kind==='offer');if(!n)throw Error('Oferta ausente: '+id);n.checkoutUrl=url;}
  const documents=await buildPublicationDocuments(state,f),validation=validatePublication({state,funnel:f,media:workspace.media||state.media||[],documents});
  validations.push({funnelId:f.id,issues:validation.issues});
  // Preserva o registro da publicação anterior: somente o rascunho muda.
  if(JSON.stringify(f)!==before)f.revision=(f.revision||1)+1;
 }
 validateComplianceFormat(state);
 const changed=JSON.stringify(state)!==JSON.stringify(original),pending=validations.some(v=>v.issues.length);
 if(pending&&!allowPending)throw Error('Pendências bloqueantes; preencha os dados ou use --allow-pending para gerar apenas rascunhos.\n'+JSON.stringify(validations,null,2));
 const quote=v=>"'"+v.replaceAll("'","''")+"'";
 const sql=changed?`-- Somente rascunhos; não modifica publications nem republica.\nUPDATE workspace SET data=${quote(JSON.stringify(state))}, revision=revision+1, updated_at=unixepoch() WHERE id='main' AND revision=${workspace.revision};\nSELECT changes() AS linhas_atualizadas;\n`:'-- Nenhuma alteração necessária.\n';
 const diff=[];
 function compare(a,b,path='state'){if(JSON.stringify(a)===JSON.stringify(b))return;if(a&&b&&typeof a==='object'&&typeof b==='object'){for(const k of new Set([...Object.keys(a),...Object.keys(b)]))compare(a[k],b[k],path+'.'+k);}else diff.push({path,before:a??null,after:b??null});}
 compare(original,state);
 return {state,changed,pending,validations,diff,sql};
}
async function main(){
 const args=process.argv.slice(2),value=key=>args.find(a=>a.startsWith(key+'='))?.slice(key.length+1);
 for(const a of args)if(!['--dry-run','--allow-pending','--emit-sql'].includes(a)&&!['--workspace-json=','--config=','--emit-sql='].some(k=>a.startsWith(k)))throw Error('Opção desconhecida: '+a);
 const input=value('--workspace-json');if(!input)throw Error('Use --workspace-json=backup.json (arquivo local com id, revision e state ou data).');
 const workspace=JSON.parse(await readFile(input,'utf8')),config=JSON.parse(await readFile(value('--config')||new URL('./compliance-funnels.config.json',import.meta.url),'utf8'));
 const plan=await planMigration(workspace,config,{allowPending:args.includes('--allow-pending')});
 console.log(JSON.stringify({modo:'dry-run local',changed:plan.changed,pending:plan.pending,diff:plan.diff,validations:plan.validations},null,2));
 if(args.includes('--emit-sql')||value('--emit-sql')){const output=value('--emit-sql')||'compliance-main-review.sql';await writeFile(output,plan.sql,{flag:'wx'});console.log('SQL para revisão humana: '+output);}
 for(const f of config.funnels)console.log('# Após revisar bucket, chave e arquivo; cadastrar também na biblioteca e usar /media/<id> no perfil:\n# wrangler r2 object put <BUCKET>/<CHAVE> --file='+f.advertiserOverride.logo+' --content-type=image/svg+xml');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(e.message);process.exitCode=1;});
