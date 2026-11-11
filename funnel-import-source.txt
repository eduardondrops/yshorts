import {resolveAdvertiserProfile,normalizeCompliance,validateComplianceFormat} from './compliance.js';
import {initialState,validateGraph,validateStageTiming,validateAnswerMemory} from './model.js';
import {createScene,safeVisualSource,defaultChoiceBox} from './visuals.js';
const object=v=>v&&typeof v==='object'&&!Array.isArray(v),idOK=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const pick=(value,keys)=>Object.fromEntries(keys.filter(k=>value?.[k]!==undefined).map(k=>[k,structuredClone(value[k])]));
const styleKeys=['src','fit','x','y','width','height','padding','radius','background','showLabel'];
const uid=()=>crypto.randomUUID();
export function publicMediaURL(value){const source=safeVisualSource(value);if(!source||!source.startsWith('https://'))return '';const h=new URL(source).hostname.toLowerCase();if(h==='localhost'||h.endsWith('.localhost')||h.endsWith('.local')||/^\[|^(?:127|10|0)\.|^169\.254\.|^192\.168\.|^172\.(?:1[6-9]|2\d|3[01])\./.test(h))return '';return source;}
export function planFunnelImport(input,library=[],files=[],allowFiles=true,{allowPendingMedia=false,allowDraftGraph=false}={}){
 const issues=[],warnings=[],error=(path,message)=>{if(issues.length<100)issues.push({path,message});};
 if(object(input)&&!input.format&&input.schemaVersion===1&&object(input.funnel))input={format:'yshorts-funnel',version:1,funnel:input.funnel,product:input.product,media:(Array.isArray(input.media)?input.media:[]).map(m=>({id:m?.id,kind:m?.kind||'video',name:m?.name,source:{libraryId:m?.id}}))};
 if(!object(input)||input.format!=='yshorts-funnel'||![1,2].includes(input.version))return {ok:false,issues:[{path:'format',message:'Use o formato yshorts-funnel, versão 1 ou 2. Baixe o modelo para começar.'}]};
 if(!Array.isArray(files)||files.some(f=>!object(f)))return {ok:false,issues:[{path:'files',message:'Lista de arquivos inválida.'}]};
 if(allowPendingMedia&&input.media===undefined)input={...input,media:[]};
 const raw=input.funnel;if(!object(raw)||!object(raw.graph)||!Array.isArray(raw.graph.nodes))return {ok:false,issues:[{path:'funnel.graph',message:'O arquivo precisa incluir o funil e suas etapas.'}]};
 if(!Array.isArray(input.media)||input.media.length>200||raw.graph.nodes.length>100)return {ok:false,issues:[{path:'media',message:'Use até 200 mídias e 100 etapas por importação.'}]};
 const text=(v,max,path,required=false)=>{if(v===undefined&&!required)return '';if(typeof v!=='string'||v.length>max||required&&!v.trim()){error(path,`Informe um texto ${required?'não vazio ':''}de até ${max} caracteres.`);return '';}return v.trim();};
 const theme=(v,path)=>{const out={};if(v===undefined)return out;if(!object(v)){error(path,'As cores precisam estar em um objeto.');return out;}for(const key of ['buttonBackground','buttonText','background','accent'])if(v[key]!==undefined){if(typeof v[key]!=='string'||!/^#[a-f0-9]{6}$/i.test(v[key]))error(path+'.'+key,'Use uma cor hexadecimal, como #2563eb.');else out[key]=v[key];}return out;};
 const utm=(v,path)=>{const out={};if(v===undefined)return out;if(!object(v)){error(path,'As UTMs precisam estar em um objeto.');return out;}for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'])if(v[key]!==undefined)out[key]=text(v[key],150,path+'.'+key);return out;};
 const aliases=new Map(),linked=[],neededFiles=[],pendingMedia=[],assetIds=new Set();
 const pending=(asset,source)=>{const id='pending-'+uid(),m={id,name:asset.name||asset.id||'Vídeo pendente',kind:asset.kind||'video',src:'/media/'+id,duration:0,pending:true,pendingSource:source?.file?{file:source.file}:{pending:true},cloud:false,demo:false};pendingMedia.push(m);return m;};
 for(const [i,asset] of input.media.entries()){
  const path='media['+i+']';if(!object(asset)||!idOK(asset.id)||assetIds.has(asset.id)){error(path,'Cada mídia precisa de um identificador único, com letras, números e hífens.');continue;}assetIds.add(asset.id);
  if(!['video','image'].includes(asset.kind)){error(path+'.kind','Use video ou image.');continue;}
  const source=asset.source;if(!object(source)||['url','libraryId','file','pending'].filter(k=>source[k]!==undefined).length!==1){error(path+'.source','Escolha uma fonte: url, libraryId, file ou pending.');continue;}
  const name=text(asset.name||asset.id,180,path+'.name',true);let media;
  if(source.libraryId!==undefined){const found=library.find(m=>m.id===source.libraryId&&m.kind===asset.kind||m.id===source.libraryId&&m.demo&&asset.kind==='video');if(!found){if(allowPendingMedia&&typeof source.libraryId==='string'){aliases.set(asset.id,pending({...asset,name},source));continue;}error(path+'.source.libraryId','Esta mídia não existe na sua biblioteca. Envie o arquivo ou informe um link.');continue;}media={...structuredClone(found),kind:asset.kind};}
  else if(source.pending!==undefined){if(source.pending!==true||!allowPendingMedia){error(path+'.source.pending','Esta mídia ainda precisa ser enviada.');continue;}media=pending({...asset,name},source);}
  else if(source.url!==undefined){const src=publicMediaURL(source.url);if(!src){error(path+'.source.url','Use um link direto HTTPS de uma mídia pública.');continue;}const duration=asset.kind==='video'?asset.duration:0,start=asset.start??0;if(asset.kind==='video'&&(!Number.isFinite(duration)||duration<=0||duration>120)){error(path+'.duration','Informe a duração do trecho em segundos, de 0 a 120.');continue;}if(!Number.isFinite(start)||start<0||start>86400){error(path+'.start','O início do trecho deve ser um número válido.');continue;}media={id:uid(),name,kind:asset.kind,src,duration,start,end:asset.kind==='video'?start+duration:undefined,poster:asset.poster||null,external:true,demo:false,cloud:false};linked.push(media);}
  else{
   const filename=source.file;if(typeof filename!=='string'||!filename||filename.length>180||/[\\/:\u0000-\u001f]/.test(filename)){error(path+'.source.file','Use apenas o nome do arquivo, como boas-vindas.mp4.');continue;}
   const file=files.find(f=>f.name===filename);if(!allowFiles||!file){if(allowPendingMedia){aliases.set(asset.id,pending({...asset,name},source));continue;}error(path+'.source.file','Adicione o arquivo '+filename+' junto do JSON.');continue;}
   const limit=asset.kind==='video'?52428800:5242880,mimes=asset.kind==='video'?['video/mp4']:['image/jpeg','image/png','image/webp','image/gif'];if(!Number.isSafeInteger(file.size)||file.size<=0||file.size>limit||!mimes.includes(file.mime)){error(path+'.source.file','Arquivo inválido ou maior que '+(asset.kind==='video'?'50 MB.':'5 MB.'));continue;}
   if(asset.kind==='video'&&(!Number.isFinite(file.duration)||file.duration<=0||file.duration>120)){error(path+'.source.file','Use um vídeo MP4 de até 2 minutos.');continue;}
   media={id:'pending-'+uid(),name,kind:asset.kind,src:'/media/pending-'+uid(),duration:file.duration||0,pending:true};neededFiles.push({assetId:asset.id,name:filename,kind:asset.kind,size:file.size,duration:file.duration||0});
  }
  aliases.set(asset.id,media);
 }
 const imageSource=(value,path)=>{
  if(value===undefined||value==='')return '';if(typeof value!=='string'){error(path,'Informe uma imagem ou referência @id.');return '';}
  if(value.startsWith('@')){const asset=aliases.get(value.slice(1));if(!asset||asset.kind!=='image'){error(path,'A referência '+value+' precisa apontar para uma imagem ou GIF.');return '';}return asset.src;}
  if(value.startsWith('/media/')){const own=library.find(m=>m.src===value&&m.kind==='image');if(!own){error(path,'Esta imagem não pertence à sua biblioteca.');return '';}return value;}
  if(value.startsWith('/assets/')&&safeVisualSource(value))return value;
  if(!publicMediaURL(value)){error(path,'Use uma imagem da biblioteca ou um link público HTTPS.');return '';}return value;
 };
 const visual=(value,path)=>{if(value===undefined)return undefined;if(!object(value)){error(path,'Configuração visual inválida.');return {};}const out=pick(value,styleKeys);if(out.src!==undefined)out.src=imageSource(out.src,path+'.src');return out;};
 for(const asset of linked)if(asset.poster)asset.poster=imageSource(asset.poster,'media.poster');
 const nodeMap=new Map(),originals=raw.graph.nodes.filter(object);for(const [i,n] of raw.graph.nodes.entries()){if(!object(n)||!idOK(n.id)||nodeMap.has(n.id))error('funnel.graph.nodes['+i+'].id','Cada etapa precisa de um identificador único.');else nodeMap.set(n.id,uid());}
 const depths=new Map([[raw.graph.startId,0]]),queue=[raw.graph.startId];for(let k=0;k<queue.length;k++){const n=originals.find(n=>n.id===queue[k]);for(const c of Array.isArray(n?.choices)?n.choices:[])if(c&&nodeMap.has(c.target)&&!depths.has(c.target)){depths.set(c.target,depths.get(n.id)+1);queue.push(c.target);}}
 const rows=new Map();
 const nodes=originals.map((n,i)=>{const path='funnel.graph.nodes['+i+']',depth=depths.get(n.id)??(Math.max(0,...depths.values())+1),row=rows.get(depth)||0;rows.set(depth,row+1);
  let media=aliases.get(n.mediaId);if(!media&&allowPendingMedia&&(n.mediaId===undefined||n.mediaId===null||n.mediaId===''||idOK(n.mediaId))){media=pending({id:n.mediaId||n.id,name:n.title,kind:'video'},{pending:true});aliases.set(n.mediaId||n.id,media);}if(!media||media.kind!=='video')error(path+'.mediaId','Selecione uma mídia de vídeo declarada no arquivo.');
  const out={id:nodeMap.get(n.id)||uid(),title:text(n.title,80,path+'.title',true),kind:n.kind,mediaId:media?.id||'missing',x:n.x??70+depth*360,y:n.y??60+row*440,utm:utm(n.utm,path+'.utm'),theme:theme(n.theme,path+'.theme'),choices:[]};
  if(!validateStageTiming(n.timing))error(path+'.timing','Use tempos entre 0 e 120 segundos e revisit: decision para mostrar as opções ao voltar.');
  else if(n.timing!==undefined)out.timing=structuredClone(n.timing);
  for(const key of ['x','y'])if(!Number.isFinite(out[key])||Math.abs(out[key])>100000){error(path+'.'+key,'A posição no canvas deve ser um número válido.');out[key]=0;}
  if(n.kind==='question'||n.kind==='offer'&&n.choices!==undefined){if(!Array.isArray(n.choices)||n.kind==='question'&&n.choices.length<1||n.choices.length>4)error(path+'.choices','Use de 1 a 4 opções por pergunta.');else out.choices=n.choices.map((c,j)=>{if(!object(c)){error(path+'.choices','Opção inválida.');return {id:uid(),label:'',target:null};}const memory=pick(c,['saveAs','value']);if(!validateAnswerMemory(memory))error(path+'.choices['+j+']','Use uma variável válida e um valor de até 80 caracteres.');return {id:uid(),...memory,label:text(c.label,80,path+'.choices['+j+'].label',true),target:nodeMap.get(c.target)||null,...(c.visual!==undefined?{visual:visual(c.visual,path+'.choices['+j+'].visual')}:{})};});}
  if(n.kind==='offer'){out.cta=text(n.cta||'Conhecer a oferta',80,path+'.cta',true);out.checkoutUrl=text(n.checkoutUrl,2048,path+'.checkoutUrl');if(!out.checkoutUrl)warnings.push('A oferta “'+out.title+'” está sem checkout próprio. Ela usa o único checkout do funil; se não houver um, configure antes de divulgar.');}
  else if(n.kind==='end'){if(n.choices?.length)error(path+'.choices','O encerramento não tem respostas.');}else if(n.kind!=='question')error(path+'.kind','Use question, offer ou end.');
  const base=createScene(out);if(n.scene!==undefined&&!object(n.scene))error(path+'.scene','Configuração da cena inválida.');const scene=object(n.scene)?n.scene:{};
  out.scene={...base,...pick(scene,['enabled','videoFit','shade','decisionLayout','choiceLayout'])};if(scene.prompt!==undefined&&!object(scene.prompt))error(path+'.scene.prompt','A pergunta na tela é inválida.');out.scene.prompt={...base.prompt,...pick(scene.prompt,['text','x','y','width','height','fontSize','color','background','align','showWhen'])};
  if(scene.images!==undefined&&!Array.isArray(scene.images))error(path+'.scene.images','As imagens livres precisam estar em uma lista.');out.scene.images=(Array.isArray(scene.images)?scene.images.slice(0,9):[]).map((img,j)=>({...visual(img,path+'.scene.images['+j+']'),id:uid(),label:text(img?.label||'Imagem',160,path+'.scene.images.label'),showWhen:img?.showWhen||'always'}));
  if(scene.cta!==undefined)out.scene.cta=visual(scene.cta,path+'.scene.cta');return out;
 });
 let product=null;if(input.product!==undefined){if(!object(input.product))error('product','O produto deve ser um objeto.');else product={id:uid(),name:text(input.product.name,80,'product.name',true),description:text(input.product.description,500,'product.description'),image:imageSource(input.product.image,'product.image')};}
 const funnel={id:uid(),name:text(raw.name,160,'funnel.name',true),description:text(raw.description,500,'funnel.description'),slug:raw.slug||'',theme:theme(raw.theme,'funnel.theme'),defaultUTM:utm(raw.defaultUTM,'funnel.defaultUTM'),pixelId:raw.pixelId||'',pixelEnabled:raw.pixelEnabled??false,cookieBannerEnabled:raw.cookieBannerEnabled===undefined?true:raw.cookieBannerEnabled,productId:product?.id||'',revision:1,published:null,graph:{startId:nodeMap.get(raw.graph.startId)||null,nodes}};
 // A identidade portátil pertence somente ao novo funil; nunca altera o workspace receptor.
 const profileKeys=['brandName','logo','legalType','legalName','cnpj','email','whatsapp','address'];
 const cleanProfile=value=>{const p=pick(value,profileKeys);if(p.address&&object(p.address))p.address=pick(p.address,['street','number','complement','district','city','state','zip']);return p;};
 try{
  validateComplianceFormat({advertiserProfile:raw.advertiserProfile,funnels:[raw]});
  funnel.advertiserOverride=raw.advertiserProfile?resolveAdvertiserProfile(cleanProfile(raw.advertiserProfile),cleanProfile(raw.advertiserOverride)):cleanProfile(raw.advertiserOverride);
  for(const key of ['logo'])if(funnel.advertiserOverride[key])funnel.advertiserOverride[key]=imageSource(funnel.advertiserOverride[key],'funnel.advertiserOverride.'+key);
  funnel.publicPresentation=pick(raw.publicPresentation,['title','description']);
  funnel.compliance=normalizeCompliance(raw.compliance);funnel.compliance.legalReview=null;
 }catch(e){error('funnel.compliance',e.message);}
 warnings.push('Importação cria apenas rascunho. Revise identidade, checkouts e documentos antes de publicar.');
 if(typeof funnel.slug!=='string'||funnel.slug&&!/^[a-z0-9][a-z0-9-]{0,79}$/.test(funnel.slug))error('funnel.slug','Use letras minúsculas, números e hífens no endereço.');
 if(typeof funnel.cookieBannerEnabled!=='boolean')error('funnel.cookieBannerEnabled','Informe um booleano para o banner de cookies.');
 if(typeof funnel.pixelEnabled!=='boolean'||funnel.pixelId&&(!/^\d{5,25}$/.test(funnel.pixelId)||typeof funnel.pixelId!=='string')||funnel.pixelEnabled&&!funnel.pixelId)error('funnel.pixelId','Informe um ID numérico válido para ativar o Pixel.');
 const resolved=[...aliases.values()];if(!issues.length)for(const item of validateGraph(funnel.graph,resolved.map(m=>({...m,pending:false})))){if(allowDraftGraph&&item.code!=='VISUAL_CONFIG')warnings.push('Antes de publicar: '+item.message);else error('graph',item.message);}
 if(pendingMedia.length)warnings.unshift(pendingMedia.length+' mídia(s) pendente(s). O rascunho pode ser editado agora; envie ou escolha as mídias antes de publicar.');
 return {ok:issues.length===0,issues,warnings,funnel,product,linkedMedia:linked,pendingMedia,media:resolved,files:neededFiles,summary:{name:funnel.name,stages:nodes.length,choices:nodes.reduce((sum,n)=>sum+n.choices.length,0),product:product?.name||null,linkedMedia:linked.length,pendingMedia:pendingMedia.length,files:new Set(neededFiles.map(f=>f.name)).size,fileBytes:[...new Map(neededFiles.map(f=>[f.name,f])).values()].reduce((sum,f)=>sum+f.size,0)}};
}
export function exportFunnelManifest(funnel,media,products=[],advertiserProfile={}){
 const f=pick(funnel,['name','description','slug','theme','defaultUTM','pixelId','pixelEnabled','cookieBannerEnabled','graph']),assets=[],seen=new Map();
 const add=(src,kind,idHint)=>{if(seen.has(src))return seen.get(src);const id='asset-'+(assets.length+1);let source;if(src.startsWith('/media/'))source={libraryId:src.slice(7)};else source={url:src.startsWith('/assets/')?'https://yshorts.site'+src:src};assets.push({id,kind,name:idHint||id,source});seen.set(src,id);return id;};
 f.graph={startId:f.graph.startId,nodes:f.graph.nodes.map(n=>({...pick(n,['id','title','kind','mediaId','x','y','utm','theme','timing','cta','checkoutUrl','scene']),choices:(n.choices||[]).map(c=>pick(c,['id','label','target','saveAs','value','visual']))}))};
 const used=new Set(f.graph.nodes.map(n=>n.mediaId));for(const id of used){const m=media.find(m=>m.id===id);if(!m)continue;const entry={id,kind:'video',name:m.name,source:m.pending?(m.pendingSource||{pending:true}):m.external?{url:m.src}:{libraryId:m.id}};if(m.external){entry.duration=m.duration;entry.start=m.start||0;if(m.poster)entry.poster=m.poster;}assets.push(entry);}
 const convert=src=>src?'@'+add(src,'image'):src;
 for(const node of f.graph.nodes){for(const choice of node.choices||[])if(choice.visual?.src)choice.visual.src=convert(choice.visual.src);for(const image of node.scene?.images||[])if(image.src)image.src=convert(image.src);if(node.scene?.cta?.src)node.scene.cta.src=convert(node.scene.cta.src);}
 const profileKeys=['brandName','logo','legalType','legalName','cnpj','email','whatsapp','address'];
 const profile=value=>{const p=pick(value,profileKeys);if(p.address)p.address=pick(p.address,['street','number','complement','district','city','state','zip']);return p;};
 f.advertiserOverride=profile(funnel.advertiserOverride);
 f.advertiserProfile=profile(resolveAdvertiserProfile(advertiserProfile,funnel.advertiserOverride));
 for(const p of [f.advertiserOverride,f.advertiserProfile])if(p.logo){const asset=media.find(m=>m.id===p.logo&&m.kind==='image');p.logo=convert(asset?.src||p.logo);}
 f.publicPresentation=pick(funnel.publicPresentation,['title','description']);
 const c=normalizeCompliance(funnel.compliance);f.compliance={educationalNotice:pick(c.educationalNotice,['enabled','text']),metaNonAffiliation:c.metaNonAffiliation,refund:pick(c.refund,['withdrawalDays','requestInstructions'])};
 const original=products.find(p=>p.id===funnel.productId),product=original?pick(original,['name','description','image']):undefined;if(product?.image)product.image=convert(product.image);
 return {$schema:'https://yshorts.site/funnel-schema.json',format:'yshorts-funnel',version:2,...(product?{product}:{}),funnel:f,media:assets};
}
export function createFunnelExport(funnel,media,products=[],advertiserProfile={}){
 if(!funnel?.graph||!Array.isArray(funnel.graph.nodes))throw Error('Selecione um funil para exportar.');
 const manifest=exportFunnelManifest(funnel,media,products,advertiserProfile),base=String(funnel.slug||funnel.name||'funil').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80).replace(/-+$/,'')||'funil';
 return {filename:'yshorts-'+base+'.json',json:JSON.stringify(manifest,null,2)+'\n'};
}
export function exampleFunnelManifest(){
 const state=initialState(),f=structuredClone(state.funnels[0]);f.name='Exemplo de funil importado';f.slug='exemplo-importado';
 f.theme={buttonBackground:'#2563eb',buttonText:'#ffffff',background:'#f4f6f8',accent:'#2563eb'};
 f.defaultUTM={utm_source:'',utm_medium:'',utm_campaign:'',utm_content:'',utm_term:''};f.pixelId='';f.pixelEnabled=false;
 f.graph.nodes.forEach(n=>{n.utm={utm_source:'',utm_medium:'',utm_campaign:'',utm_content:'',utm_term:''};n.theme={};n.scene=createScene(n);n.choices=n.choices.map((c,i)=>({...c,visual:{src:'',...defaultChoiceBox(i,n.choices.length),fit:'contain',padding:4,radius:14,background:'transparent',showLabel:true}}));if(n.kind==='offer')n.scene.cta={src:'',x:8,y:78,width:84,height:13,fit:'contain',padding:4,radius:14,background:'transparent',showLabel:true};});
 f.advertiserOverride={brandName:'Marca fictícia de exemplo',legalType:'PJ',legalName:'EMPRESA FICTÍCIA — PENDENTE',cnpj:'PENDENTE',email:'contato@<dominio>',whatsapp:'PENDENTE',address:null};
 f.publicPresentation={title:'Quiz educativo fictício',description:'Exemplo fictício para montar seu rascunho.'};
 f.compliance={educationalNotice:{enabled:true,text:'Conteúdo educativo. Não substitui orientação de um pediatra ou profissional de saúde.'},metaNonAffiliation:true,refund:{withdrawalDays:7,requestInstructions:'PENDENTE — informe o canal real de reembolso.'}};
 for(const n of f.graph.nodes)if(n.kind==='offer')n.checkoutUrl='PENDENTE';
 const manifest=exportFunnelManifest(f,state.media,state.products);manifest.product.image='';
 return {$schema:'https://yshorts.site/funnel-schema.json',...manifest};
}