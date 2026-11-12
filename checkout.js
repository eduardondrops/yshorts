export function safeCheckoutURL(raw){
 if(typeof raw!=='string'||!raw.trim()||raw.length>2048||/[\u0000-\u0020]/.test(raw.trim()))return '';
 try{const url=new URL(raw.trim());return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';}catch{return '';}
}
export function resolveCheckout(node,graph){
 if(node?.kind!=='offer')return {ok:false,code:'CHECKOUT_KIND',message:'Esta etapa não possui um botão de oferta.'};
 if(node.checkoutUrl!==undefined&&node.checkoutUrl!==null&&node.checkoutUrl!==''){const url=safeCheckoutURL(node.checkoutUrl);return url?{ok:true,url,source:'stage'}:{ok:false,code:'CHECKOUT_INVALID',message:'O endereço de checkout desta etapa é inválido.'};}
 const urls=new Set((graph?.nodes||[]).filter(n=>n.kind==='offer').map(n=>safeCheckoutURL(n.checkoutUrl)).filter(Boolean));
 if(urls.size===1)return {ok:true,url:[...urls][0],source:'shared'};
 return {ok:false,code:urls.size>1?'CHECKOUT_AMBIGUOUS':'CHECKOUT_MISSING',message:urls.size>1?'Este funil possui checkouts diferentes. Escolha o endereço para esta etapa.':'Informe um endereço de checkout nesta etapa ou em outra oferta do mesmo funil.'};
}
export function checkoutDestination(node,graph,utm={}){
 const result=resolveCheckout(node,graph);if(!result.ok)return result;const url=new URL(result.url);
 for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'])if(typeof utm[key]==='string'&&utm[key])url.searchParams.set(key,utm[key].slice(0,150));
 return {...result,url:url.href};
}
// A mesma resolução é usada no painel, no player e na publicação no servidor.
export function validateCheckoutOffers(graph){
 return (graph?.nodes||[]).flatMap((node,index)=>{
  if(node.kind!=='offer')return [];
  const result=resolveCheckout(node,graph);
  return result.ok?[]:[{code:result.code,severity:'error',scope:'node',nodeId:node.id,path:`graph.nodes[${index}].checkoutUrl`,message:result.message,action:'open-node'}];
 });
}

const CHECKOUT_ATTRIBUTION_FUNNEL_IDS=Object.freeze(['c4bdfe8d-ca9c-4482-8217-d3c8d296163a']);
export function appendCheckoutAttribution(url,{funnelId,sessionId,search}={}){
 if(!CHECKOUT_ATTRIBUTION_FUNNEL_IDS.includes(funnelId))return url;
 const existing=new URL(url).searchParams,added=new URLSearchParams();
 const append=(key,value,limit=150)=>{if(!existing.has(key)&&typeof value==='string'&&value)added.append(key,value.slice(0,limit));};
 append('src','yshorts');
 if(typeof sessionId==='string'&&/^[a-f0-9]{8}/i.test(sessionId))append('sck',sessionId.slice(0,8).toLowerCase());
 const incoming=new URLSearchParams(search);
 for(const key of ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'])append(key,incoming.get(key));
 append('fbclid',incoming.get('fbclid'),500);
 if(!added.size)return url;
 // Preserve the original query bytes; only serialize the new parameters.
 const hashIndex=url.indexOf('#'),base=hashIndex<0?url:url.slice(0,hashIndex),hash=hashIndex<0?'':url.slice(hashIndex);
 return base+(base.includes('?')?(base.endsWith('?')||base.endsWith('&')?'':'&'):'?')+added.toString()+hash;
}
