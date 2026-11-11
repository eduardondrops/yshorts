import {emptyAdvertiserProfile,normalizeComplianceState} from './compliance.js';
export {normalizeComplianceState as normalizeState};
import {validateCheckoutOffers} from './checkout.js';
import {validateVisualNode,renderVariableText} from './visuals.js';
export const STORAGE_KEY = 'ramo.pilot.v1';
export const uid = () => crypto.randomUUID();
export const clone = value => structuredClone(value);
export function formatDuration(seconds) {
 const total=Number.isFinite(seconds)?Math.max(0,Math.round(seconds)):0;
 return [Math.floor(total/60),total%60].map(value=>String(value).padStart(2,'0')).join(':');
}
const timingKeys=['choicesAt','checkoutAt','skipAfter','revisit'];
const validSecond=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=120;
export function validateStageTiming(timing) {
 if(timing===undefined)return true;
 return !!timing&&typeof timing==='object'&&!Array.isArray(timing)&&Object.entries(timing).every(([key,value])=>
  timingKeys.includes(key)&&(key==='revisit'?value==='decision':validSecond(value)));
}
export function decisionVisibility(node,{elapsed=0,playing=false,ended=false}={}) {
 const timing=node.timing||{};
 const due=time=>ended||playing&&validSecond(time)&&elapsed>=time;
 const hasChoices=!!node.choices?.length&&node.kind!=='end',hasCheckout=node.kind==='offer';
 const choices=hasChoices&&due(timing.choicesAt),checkout=hasCheckout&&due(timing.checkoutAt);
 const skip=!ended&&due(timing.skipAfter)&&(hasChoices&&!choices||hasCheckout&&!checkout);
 return {choices,checkout,skip};
}
export function validateAnswerMemory(choice) {
 const key=choice.saveAs,value=choice.value;
 return (key===undefined||typeof key==='string'&&key.length<=64&&/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(key)&&!key.endsWith('_label'))&&
  (value===undefined||typeof value==='string'&&value.length<=80);
}
export function rememberAnswer(variables,choice) {
 if(!choice?.saveAs||!validateAnswerMemory(choice))return variables;
 const label=renderVariableText(choice.label,variables);
 return {...variables,[choice.saveAs]:choice.value?.trim()||label,[choice.saveAs+'_label']:label};
}
export const builtinMedia = [
  {id:'demo-intro',name:'01 · Boas-vindas',src:'/assets/presenter.mp4',poster:'/assets/presenter.jpg',start:0,end:4,duration:4,demo:true},
  {id:'demo-a',name:'02 · Primeiro caminho',src:'/assets/presenter.mp4',poster:'/assets/presenter.jpg',start:4,end:8,duration:4,demo:true},
  {id:'demo-b',name:'03 · Segundo caminho',src:'/assets/presenter.mp4',poster:'/assets/presenter.jpg',start:8,end:12,duration:4,demo:true},
  {id:'demo-offer',name:'04 · Encerramento',src:'/assets/presenter.mp4',poster:'/assets/presenter.jpg',start:12,end:16,duration:4,demo:true},
];
export function blankGraph() { return {startId:null,nodes:[]}; }
export function initialState() {
 const graph = {startId:'welcome',nodes:[
  {id:'welcome',title:'Vamos começar uma conversa?',kind:'question',mediaId:'demo-intro',x:70,y:260,choices:[{id:'choice-a',label:'Quero conhecer melhor',target:'path-a'},{id:'choice-b',label:'Já sei o que procuro',target:'path-b'}]},
  {id:'path-a',title:'Conte um pouco mais',kind:'question',mediaId:'demo-a',x:430,y:60,choices:[{id:'choice-c',label:'Ver o próximo passo',target:'offer'}]},
  {id:'path-b',title:'Direto ao ponto',kind:'question',mediaId:'demo-b',x:430,y:460,choices:[{id:'choice-d',label:'Quero continuar',target:'offer'}]},
  {id:'offer',title:'Seu próximo passo',kind:'offer',mediaId:'demo-offer',x:790,y:260,choices:[],cta:'Conhecer a oferta',checkoutUrl:''},
 ]};
 return normalizeComplianceState({advertiserProfile:emptyAdvertiserProfile(),schemaVersion:1,currentId:'funnel-demo',products:[{id:'product-demo',name:'Produto demonstrativo',description:'Um espaço para sua futura oferta. Nenhum nicho definido.'}],funnels:[{id:'funnel-demo',productId:'product-demo',name:'Uma conversa, dois caminhos',description:'Seu primeiro funil interativo',revision:1,graph,published:null}],media:clone(builtinMedia),domains:[{id:'domain-demo',hostname:'sua-oferta.example',path:'/',funnelId:'funnel-demo',simulated:true}],events:[]});
}
export function validateGraph(graph, media) {
 const issues=[]; const ids=new Set(graph.nodes.map(n=>n.id)); const assets=new Set(media.filter(m=>!m.pending&&m.kind!=='image').map(m=>m.id));
 const add=(code,message,nodeId)=>issues.push({code,message,nodeId});
 if(!graph.nodes.length)add('EMPTY','Adicione pelo menos um vídeo.');
 if(graph.nodes.length>100)add('LIMIT','Use até 100 etapas neste piloto.');
 if(ids.size!==graph.nodes.length)add('DUPLICATE','Existem etapas com o mesmo identificador.');
 if(!ids.has(graph.startId))add('START','Defina qual vídeo inicia a conversa.');
 for(const n of graph.nodes){
  issues.push(...validateVisualNode(n));
  if(!validateStageTiming(n.timing))add('STAGE_TIMING','Informe tempos de 0 a 120 segundos para esta etapa.',n.id);
  if(!n.title?.trim())add('TITLE','Dê um título à etapa.',n.id);
  if(!assets.has(n.mediaId))add('MEDIA','Selecione um vídeo para a etapa.',n.id);
  if(n.kind==='question'||n.kind==='offer'){
   if(!Array.isArray(n.choices)||n.choices.length>4||n.kind==='question'&&!n.choices.length)add('CHOICES',n.kind==='question'?'Adicione de 1 a 4 respostas. Se este é o último vídeo, escolha o tipo Encerramento.':'Use até 4 respostas além do botão da oferta.',n.id);
   for(const [i,c] of (n.choices||[]).entries()){
    if(!c.label?.trim())add('LABEL','Escreva o texto da resposta '+(i+1)+'.',n.id);
    if(!ids.has(c.target))add('TARGET','Conecte a resposta “'+(c.label||String(i+1))+'” ao próximo vídeo.',n.id);
    if(!validateAnswerMemory(c))add('ANSWER_MEMORY','Use uma variável como dog.main_problem e um valor de até 80 caracteres na resposta '+(i+1)+'.',n.id);
   }
  }
  if(n.kind==='offer'){
   if(!n.cta?.trim())add('CTA','Escreva o texto do botão final.',n.id);
  }else if(n.kind==='end'){
   if(n.choices?.length)add('END_EDGES','O encerramento não tem respostas. Use Pergunta ou Oferta para continuar o caminho.',n.id);
  }else if(n.kind!=='question')add('KIND','Escolha Pergunta, Oferta ou Encerramento.',n.id);
 }
 const visited=new Set(),byId=new Map(graph.nodes.map(n=>[n.id,n]));
 function visit(id){if(visited.has(id)||!ids.has(id))return;visited.add(id);for(const c of byId.get(id).choices||[])visit(c.target);}
 if(ids.has(graph.startId))visit(graph.startId);
 for(const n of graph.nodes)if(!visited.has(n.id))add('UNREACHABLE','Esta etapa não está conectada ao início.',n.id);
 // Returning to a previous video is valid when the path still has an exit.
 const exits=new Set(graph.nodes.filter(n=>n.kind==='offer'||n.kind==='end').map(n=>n.id));
 let grew=true;while(grew){grew=false;for(const n of graph.nodes)if(!exits.has(n.id)&&(n.choices||[]).some(c=>exits.has(c.target))){exits.add(n.id);grew=true;}}
 for(const n of graph.nodes)if(visited.has(n.id)&&n.kind==='question'&&n.choices?.length&&!exits.has(n.id)&&n.choices.every(c=>ids.has(c.target)))add('NO_EXIT','Este caminho não chega a uma oferta ou encerramento. Conecte uma resposta a uma saída.',n.id);
 if(!graph.nodes.some(n=>n.kind==='offer'))add('NO_OFFER','Adicione uma etapa de oferta para encerrar a conversa.');
 return [...issues.map(issue=>({severity:'error',scope:issue.nodeId?'node':'graph',path:issue.nodeId?`graph.nodes[${graph.nodes.findIndex(n=>n.id===issue.nodeId)}]`:'graph',action:issue.nodeId?'open-node':'review-graph',...issue})),...validateCheckoutOffers(graph)];
}
export function publishFunnel(funnel,media) {
 const issues=validateGraph(funnel.graph,media);if(issues.length)return {ok:false,issues};
 const published={version:(funnel.published?.version||0)+1,graph:clone(funnel.graph),at:new Date().toISOString()};
 return {ok:true,published};
}
export function duplicateGraph(graph) {
 const remap=new Map(graph.nodes.map(n=>[n.id,uid()]));
 return {startId:remap.get(graph.startId)||null,nodes:graph.nodes.map(n=>({...clone(n),id:remap.get(n.id),choices:(n.choices||[]).map(c=>({...clone(c),id:uid(),target:remap.get(c.target)||null}))}))};
}
export function removeNode(graph,id) {
 graph.nodes=graph.nodes.filter(n=>n.id!==id);if(graph.startId===id)graph.startId=null;
 for(const n of graph.nodes)for(const c of n.choices||[])if(c.target===id)c.target=null;
 return graph;
}
export function normalizeDomain(value) {
 const raw=value.trim().toLowerCase();if(!raw||raw.includes('/')||raw.includes(':')||raw.includes('*'))throw Error('Informe apenas o domínio, sem https:// ou caminho.');
 const host=new URL('https://'+raw).hostname;
 if(!host.includes('.')||host.endsWith('.')||!host.split('.').every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(p)))throw Error('Informe um domínio válido, como oferta.exemplo.com.');
 return host;
}
export function normalizePath(value) {
 const s=value.trim()||'/';if(!s.startsWith('/')||/[?#\\%]/.test(s)||s.includes('//')||s.split('/').some(p=>p==='.'||p==='..')||/^\/(api|assets)(\/|$)/.test(s))throw Error('Use um caminho como / ou /minha-oferta, sem parâmetros.');
 return s==='/'?s:s.replace(/\/+$/,'');
}