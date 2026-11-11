// Shared scene geometry, validation and rendering. Coordinates use the 9:16 frame, in percent.
export const VISUAL_FITS=['contain','cover','fill'];
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const finite=(v,fallback)=>Number.isFinite(v)?v:fallback;
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
export function safeVisualSource(value){
 if(typeof value!=='string'||value.length>2048||/[\u0000-\u0020]/.test(value))return '';
 if(/^\/media\/[a-zA-Z0-9-]+$/.test(value)||/^\/assets\/[a-zA-Z0-9_.-]+$/.test(value))return value;
 try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';}catch{return '';}
}
export function normalizeVisualBox(value={},defaults={x:8,y:72,width:84,height:17}){
 const width=clamp(finite(value.width,defaults.width),8,100),height=clamp(finite(value.height,defaults.height),4,100);
 return {x:clamp(finite(value.x,defaults.x),0,100-width),y:clamp(finite(value.y,defaults.y),0,100-height),width,height};
}
export function defaultChoiceBox(index,count=4,layout='grid'){
 if(layout==='list')return {x:8,y:51+index*11,width:84,height:9};
 return {x:7+(index%2)*46,y:(count>2?54:74)+Math.floor(index/2)*20,width:40,height:18};
}
export function visualStyle(value={},defaults){
 return {...normalizeVisualBox(value,defaults),src:safeVisualSource(value.src),fit:VISUAL_FITS.includes(value.fit)?value.fit:'contain',padding:clamp(finite(value.padding,4),0,15),radius:clamp(finite(value.radius,14),0,30),background:/^#[a-f0-9]{6}$/i.test(value.background||'')?value.background:'transparent',showLabel:value.showLabel!==false};
}
export function createScene(node){
 return {enabled:true,decisionLayout:'bottom',choiceLayout:'auto',videoFit:'cover',shade:28,prompt:{text:node.kind==='question'?node.title:'',x:8,y:37,width:84,height:14,fontSize:4.3,color:'#ffffff',background:'transparent',align:'center',showWhen:'choices'},images:[]};
}
export const decisionLayoutMode=node=>node.scene?.decisionLayout==='free'?'free':'bottom';
export function decisionChoiceLayout(node){if(['grid','list'].includes(node.scene?.choiceLayout))return node.scene.choiceLayout;return (node.choices||[]).filter(c=>safeVisualSource(c.visual?.src)).length>=2?'grid':'list';}
export function visualAssetSources(node){
 return [...new Set([...(node.scene?.images||[]).map(x=>x.src),...(node.choices||[]).map(c=>c.visual?.src),node.scene?.cta?.src].filter(src=>safeVisualSource(src)))];
}
export function validateVisualNode(node){
 const issues=[],add=message=>issues.push({code:'VISUAL_CONFIG',message,nodeId:node.id});
 const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
 const checkBox=v=>{
  for(const [key,min,max] of [['x',0,100],['y',0,100],['width',8,100],['height',4,100],['padding',0,15],['radius',0,30]])if(v[key]!==undefined&&(!Number.isFinite(v[key])||v[key]<min||v[key]>max))add('Use posições e tamanhos válidos dentro do vídeo.');
  if(Number.isFinite(v.x)&&Number.isFinite(v.width)&&v.x+v.width>100.001||Number.isFinite(v.y)&&Number.isFinite(v.height)&&v.y+v.height>100.001)add('Mantenha os elementos dentro do vídeo 9:16.');
  if(v.fit!==undefined&&!VISUAL_FITS.includes(v.fit))add('Escolha encaixar, preencher ou esticar a imagem.');
  if(v.background!==undefined&&v.background!=='transparent'&&!/^#[a-f0-9]{6}$/i.test(v.background))add('Use uma cor válida no fundo do elemento.');
  if(v.showLabel!==undefined&&typeof v.showLabel!=='boolean')add('A exibição do nome da opção é inválida.');
  if(v.src!==undefined&&v.src!==''&&!safeVisualSource(v.src))add('Use uma imagem enviada ao projeto ou um link HTTPS válido.');
 };
 for(const choice of node.choices||[])if(choice.visual!==undefined){if(!object(choice.visual))add('Configuração visual da resposta inválida.');else checkBox(choice.visual);}
 if(node.scene===undefined)return issues;
 const scene=node.scene;if(!object(scene)){add('Configuração dos elementos da etapa inválida.');return issues;}
 if(typeof scene.enabled!=='boolean')add('Escolha onde as opções devem aparecer.');
 if(scene.decisionLayout!==undefined&&!['bottom','free'].includes(scene.decisionLayout))add('Escolha posicionamento no rodapé ou livre para as opções.');
 if(scene.choiceLayout!==undefined&&!['auto','grid','list'].includes(scene.choiceLayout))add('Escolha organização automática, em grade ou em lista para as opções.');
 if(scene.videoFit!==undefined&&!['cover','contain'].includes(scene.videoFit))add('Ajuste de enquadramento do vídeo inválido.');
 if(scene.shade!==undefined&&(!Number.isFinite(scene.shade)||scene.shade<0||scene.shade>70))add('Use um escurecimento de 0 a 70.');
 if(scene.prompt!==undefined){const p=scene.prompt;if(!object(p))add('Pergunta na tela inválida.');else{checkBox(p);if(typeof p.text!=='string'||p.text.length>500)add('Use até 500 caracteres na pergunta da tela.');if(p.fontSize!==undefined&&(!Number.isFinite(p.fontSize)||p.fontSize<3||p.fontSize>10))add('Use um tamanho de texto entre 3 e 10.');if(p.color!==undefined&&!/^#[a-f0-9]{6}$/i.test(p.color))add('Use uma cor válida na pergunta.');if(p.align!==undefined&&!['left','center','right'].includes(p.align))add('Alinhamento de texto inválido.');if(p.showWhen!==undefined&&!['always','choices'].includes(p.showWhen))add('Momento de exibição inválido.');}}
 if(scene.images!==undefined&&!Array.isArray(scene.images))add('Lista de imagens da etapa inválida.');
 else if((scene.images||[]).length>8)add('Use até 8 imagens livres por etapa.');
 else{const ids=new Set();for(const image of scene.images||[]){if(!object(image)){add('Imagem da etapa inválida.');continue;}if(typeof image.id!=='string'||!image.id||image.id.length>80||ids.has(image.id))add('Identificador de imagem inválido ou repetido.');ids.add(image.id);checkBox(image);if(!safeVisualSource(image.src))add('Escolha a imagem ou GIF antes de salvar.');if(image.showWhen!==undefined&&!['always','choices'].includes(image.showWhen))add('Momento de exibição da imagem inválido.');if(image.label!==undefined&&(typeof image.label!=='string'||image.label.length>160))add('Use até 160 caracteres no nome da imagem.');}}
 if(scene.cta!==undefined){if(!object(scene.cta))add('Botão da oferta inválido.');else checkBox(scene.cta);}
 return issues;
}
const sceneStyle=v=>`--scene-padding:${v.padding}%;--scene-radius:${v.radius/3.6}cqw;--scene-fit:${v.fit};--scene-background:${v.background}`;
const frameStyle=v=>`left:${v.x}%;top:${v.y}%;width:${v.width}%;height:${v.height}%;${sceneStyle(v)}`;
function imageMarkup(v,label){return `<span class="scene-image-wrap"><img class="scene-image" src="${escapeHTML(v.src)}" alt="${escapeHTML(label||'')}" draggable="false" referrerpolicy="no-referrer"><span class="scene-image-failed" aria-hidden="true">Imagem indisponível</span></span>`;}
export function renderVariableText(value,variables={}){
 return String(value??'').replace(/{{\s*([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*)\s*(?:\|([^{}]*))?}}/g,(_,key,fallback)=>Object.hasOwn(variables,key)&&variables[key]!==''?variables[key]:fallback?.trim()||'');
}
export function renderVisualScene(node,{waiting=false,showChoices=waiting,showCheckout=waiting,editor=false,selectedId='',checkoutHref='',variables}={}){
 const decision=waiting||showChoices||showCheckout;
 const copy=value=>editor?value:renderVariableText(value,variables);
 const scene=node.scene;if(!scene?.enabled&&!editor)return '';
 let checkoutLink='';if(!editor&&typeof checkoutHref==='string'&&checkoutHref.length<=16384&&!/[\u0000-\u0020]/.test(checkoutHref)){try{const url=new URL(checkoutHref);if(url.protocol==='https:'&&!url.username&&!url.password)checkoutLink=url.href;}catch{}}
 const docked=decisionLayoutMode(node)==='bottom',parts=[],editAttrs=id=>editor?` data-scene-item="${escapeHTML(id)}" tabindex="0" role="button"`:'';
 const isDecision=id=>id==='prompt'||id==='cta'||(node.choices||[]).some(c=>c.id===id);
 const handles=id=>editor&&selectedId===id&&!(docked&&isDecision(id))?'<span class="scene-resize" data-scene-resize aria-label="Arraste para redimensionar"></span>':'';
 const selected=id=>editor&&selectedId===id?' is-selected':'';
 if(decision||editor)parts.push(`<div class="scene-shade" style="opacity:${clamp(finite(scene?.shade,28),0,70)/100}"></div>`);
 for(const image of scene?.images||[]){if(!decision&&!editor&&image.showWhen==='choices')continue;const v=visualStyle(image,{x:25,y:16,width:50,height:28});parts.push(`<div class="scene-item scene-decoration${selected(image.id)}" style="${frameStyle(v)}"${editAttrs(image.id)} aria-label="${escapeHTML(image.label||'Imagem livre')}">${v.src?imageMarkup(v,image.label):'<span class="scene-image-placeholder">Escolha uma imagem ou GIF</span>'}${handles(image.id)}</div>`);}
 const prompt=scene?.prompt,promptText=copy(prompt?.text);let promptMarkup='';
 if(promptText&&(decision||editor||prompt.showWhen==='always')){const v=visualStyle(prompt,{x:8,y:37,width:84,height:14}),color=docked?'#ffffff':/^#[a-f0-9]{6}$/i.test(prompt.color||'')?prompt.color:'#ffffff',align=['left','center','right'].includes(prompt.align)?prompt.align:'center';promptMarkup=`<div class="scene-item scene-prompt${docked?' scene-dock-prompt':''}${selected('prompt')}" style="${docked?sceneStyle(v):frameStyle(v)};color:${color};font-size:${clamp(finite(prompt.fontSize,4.3),3,10)}cqw;text-align:${align}"${editAttrs('prompt')}>${escapeHTML(promptText)}${handles('prompt')}</div>`;}
 const options=[...(node.choices||[]),...(node.kind==='offer'?[{id:'cta',label:node.cta||'Continuar',visual:scene?.cta}]:[])];
 const buttons=options.map((choice,i)=>{
  if(!editor&&!(choice.id==='cta'?showCheckout:showChoices))return '';
  const label=copy(choice.label)||'Continuar',cta=choice.id==='cta',v=visualStyle(choice.visual,cta?{x:8,y:83,width:84,height:11}:node.kind==='offer'?{x:8,y:50+i*8,width:84,height:7}:defaultChoiceBox(i,options.length)),previewLink=cta&&checkoutLink,tag=editor?'div':previewLink?'a':'button',action=cta?'checkout':'choose',hasImage=!!v.src;
  const style=docked?`${sceneStyle(v)};--dock-ratio:${clamp(v.width/v.height*9/16,.7,5)}`:frameStyle(v);
  const attrs=editor?editAttrs(choice.id):previewLink?`href="${escapeHTML(checkoutLink)}" target="_blank" rel="noopener noreferrer" data-preview-checkout aria-label="${escapeHTML(label)}"`:`type="button" data-action="${action}" data-id="${escapeHTML(choice.id)}" aria-label="${escapeHTML(label)}"`;
  return `<${tag} class="scene-item scene-choice ${hasImage?'scene-choice-media':'scene-choice-text'}${cta?' scene-cta':''}${v.showLabel?' has-label':''}${selected(choice.id)}" style="${style}" ${attrs}>${hasImage?imageMarkup(v,''):'<span class="scene-choice-copy">'+escapeHTML(label)+'</span>'}${hasImage&&v.showLabel?'<span class="scene-choice-label">'+escapeHTML(label)+'</span>':''}${handles(choice.id)}</${tag}>`;
 }).join('');
 if(docked&&(promptMarkup||buttons))parts.push(`<section class="scene-decision-dock" aria-label="Opções da conversa">${promptMarkup}${buttons?`<div class="scene-dock-options ${decisionChoiceLayout(node)==='grid'?'is-grid':'is-list'}">${buttons}</div>`:''}</section>`);
 else{if(promptMarkup)parts.push(promptMarkup);if(buttons)parts.push(buttons);}
 return parts.join('');
}

// Public decisions always stay in the video, including legacy text-only scenes.
export function renderQuizScene(node,{waiting=false,showChoices=waiting,showCheckout=waiting,checkoutHref='',variables}={}){return renderVisualScene({...node,scene:{...createScene(node),...node.scene,enabled:true}},{waiting,showChoices,showCheckout,checkoutHref,variables});}