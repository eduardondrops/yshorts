// Escolhas locais nunca são prova de autorização: somente o recibo confirmado pela API.
export function createConsent({request,path,onChange=()=>{},clock=()=>Date.now()/1000}){
 let data={state:'unknown',categories:{necessary:true,analytics:false,marketing:false}},generation=0,notified=false;
 const blocked=value=>({...value,state:'unknown',categories:{necessary:true,analytics:false,marketing:false}});
 // Comparação explícita evita notificações por ordem de propriedades ou novos objetos do GET.
 const signature=value=>JSON.stringify([value.state,!!value.categories?.analytics,!!value.categories?.marketing,value.expiresAt,value.noticeVersion,value.documentSetId,value.urls?.privacy,value.urls?.terms,value.urls?.refund]);
 const update=next=>{const changed=!notified||signature(data)!==signature(next);data=next;if(changed){notified=true;onChange(data);}};
 const block=()=>{generation++;update(blocked(data));};
 return {get data(){return data;},canTrack(provider){return data.expiresAt>clock()&&!!data.categories[provider==='analytics'?'analytics':'marketing']&&['accepted','customized'].includes(data.state);},block,
 async refresh(){const g=++generation;try{const next=await request('GET',{path});if(g===generation)update(next.state==='unknown'||!(next.expiresAt>clock())?blocked(next):next);}catch{if(g===generation){if(data.categories.analytics||data.categories.marketing)update(blocked(data));else if(!notified)update(data);}}return data;},
 async choose(action,categories){block();const g=generation;try{const next=await request('POST',{path,noticeVersion:data.noticeVersion,documentSetId:data.documentSetId,action,categories});if(g!==generation)return false;update(next);return true;}catch(error){if(g===generation&&error.current)update(blocked(error.current));return false;}}
 };
}

export const googleDefaults={ad_storage:'denied',analytics_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'};
// Google e Taboola permanecem sem carregador até configuração e atualização dos avisos.
export const disabledAdapters={google:{enabled:false,defaults:googleDefaults},taboola:{enabled:false}};
export function mountConsent({path=location.pathname,pixelId='',pixelEnabled=false}={}){
 let channel,root,custom=false,initialized=false,scriptAdded=false,pageViewSent=false,pending=null,retryTimer,remoteBlocked=false,metaAllowed=null;
 const announce=message=>{try{localStorage.setItem(key,JSON.stringify({message,time:Date.now()}));}catch{}channel?.postMessage(message);};
 const key='ys-consent-change:'+path;
 try{for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k?.startsWith('ys-marketing-'))localStorage.removeItem(k);}}catch{}
 function meta(data){
  const allowed=consent.canTrack('meta');if(allowed===metaAllowed)return;metaAllowed=allowed;
  if(!allowed){initialized=false;if(window.fbq){if(window.fbq.queue)window.fbq.queue.length=0;window.fbq('consent','revoke');}try{for(const n of ['_fbp','_fbc']){const expired=n+'=; Max-Age=0; Path=/; Secure; SameSite=Lax';document.cookie=expired;if(location.hostname)document.cookie=expired+'; Domain='+location.hostname;}}catch{}return;}
  if(!pixelEnabled||!/^\d{5,25}$/.test(pixelId))return;
  if(!window.fbq){const q=function(){q.callMethod?q.callMethod.apply(q,arguments):q.queue.push(arguments);};q.queue=[];q.loaded=true;q.version='2.0';q.push=q;window.fbq=window._fbq=q;}
  window.fbq('consent','grant');
  if(!initialized){initialized=true;window.fbq('init',pixelId);if(!pageViewSent){pageViewSent=true;window.fbq('trackSingle',pixelId,'PageView');}if(!scriptAdded){scriptAdded=true;const script=document.createElement('script');script.async=true;script.src='https://connect.facebook.net/en_US/fbevents.js';document.head.append(script);}}
 }
 const consent=createConsent({path,request:async(method,body)=>{const r=await fetch('/api/public/consent'+(method==='GET'?'?'+new URLSearchParams({path}):''),{method,credentials:'same-origin',headers:method==='POST'?{'Content-Type':'application/json'}:{},...(method==='POST'?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw Object.assign(Error('Não foi possível salvar. Tente novamente.'),{current:r.status===409?data:null});return data;},onChange:data=>{meta(data);if(data.state==='unknown')render();else root?.remove();}});
 function render(){
  root?.remove();root=document.createElement('section');root.className='cookie-banner';root.setAttribute('aria-label','Preferências de cookies');
  root.innerHTML='<h2>Suas preferências de cookies</h2><p>Necessários: sessão técnica, segurança e sua escolha. Estatísticas e marketing são opcionais. Você pode assistir e comprar sem aceitá-los.</p><a data-privacy>Política de Privacidade</a><div class="cookie-options"'+(custom?'':' hidden')+'><label><input type="checkbox" checked disabled> Necessários (sempre)</label><label><input type="checkbox" name="analytics"> Estatísticas</label><label><input type="checkbox" name="marketing"> Marketing</label></div><div class="cookie-actions"><button data-choice="accept">Aceitar opcionais</button><button data-choice="reject">Recusar opcionais</button><button data-choice="customize">'+(custom?'Salvar preferências':'Personalizar')+'</button></div><p role="status"></p>';
  const link=consent.data.urls?.privacy||path.replace(/\/(privacidade|termos|reembolso)\/?$/,'').replace(/\/$/,'')+'/privacidade';if(link?.startsWith('/')&&!link.startsWith('//'))root.querySelector('[data-privacy]').href=link;
  root.addEventListener('click',async e=>{let action=e.target.dataset.choice;if(!action)return;if(action==='customize'&&!custom){custom=true;render();return;}if(action==='reject'&&['accepted','customized'].includes(consent.data.state))action='withdraw';const categories={analytics:!!root.querySelector('[name="analytics"]').checked,marketing:!!root.querySelector('[name="marketing"]').checked};pending={action,categories};announce('block');const ok=await consent.choose(action,categories);if(ok){pending=null;clearTimeout(retryTimer);root.remove();announce('changed');}else{render();root.querySelector('[role="status"]').textContent='Não foi possível salvar. As opções continuam bloqueadas; o vídeo e a compra estão disponíveis.';if(action==='reject'||action==='withdraw')retryTimer=setTimeout(retry,5000);}});
  document.body.append(root);
 }
 async function retry(){if(!pending)return;const {action,categories}=pending;if(await consent.choose(action,categories)){pending=null;announce('changed');}else retryTimer=setTimeout(retry,15000);}
 function receive(message){if(message==='block'){remoteBlocked=true;consent.block();return;}remoteBlocked=false;if(!pending)void consent.refresh();}
 try{channel=new BroadcastChannel(key);channel.onmessage=e=>receive(e.data);}catch{}
 window.addEventListener('storage',e=>{if(e.key===key){try{receive(JSON.parse(e.newValue).message);}catch{consent.block();}}});
 window.addEventListener('yshorts:cookie-preferences',()=>{custom=false;render();});
 window.addEventListener('focus',()=>{if(pending)void retry();else if(!remoteBlocked)void consent.refresh();});
 setInterval(()=>{if(consent.data.state!=='unknown'&&!consent.canTrack('meta')&&!consent.canTrack('analytics')&&consent.data.expiresAt<=Date.now()/1000){consent.block();}},1000);
 void consent.refresh();return {get data(){return consent.data;},canTrack(provider){return ['analytics','meta'].includes(provider)&&consent.canTrack(provider)&&(provider!=='meta'||pixelEnabled&&/^\d{5,25}$/.test(pixelId)&&!!window.fbq);}};
}
