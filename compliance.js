import {validateCheckoutOffers,safeCheckoutURL} from './checkout.js';
export const COMPLIANCE_VERSION=1;
export const EDUCATIONAL_NOTICE='Conteúdo educativo. Não substitui orientação de um pediatra ou profissional de saúde.';
const fields=['brandName','logo','legalType','legalName','cnpj','email','whatsapp'];
const addressFields=['street','number','complement','district','city','state','zip'];
const text=value=>typeof value==='string'?value.trim():'';
export function emptyAdvertiserProfile(){return {brandName:'',logo:'',legalType:'PJ',legalName:'',cnpj:'',email:'',whatsapp:'',address:Object.fromEntries(addressFields.map(k=>[k,'']))};}
export function normalizeCompliance(value={}){return {educationalNotice:{enabled:value?.educationalNotice?.enabled===true,text:text(value?.educationalNotice?.text)},metaNonAffiliation:value?.metaNonAffiliation===true,refund:{withdrawalDays:7,requestInstructions:text(value?.refund?.requestInstructions)},legalReview:value?.legalReview&&typeof value.legalReview.documentHash==='string'&&typeof value.legalReview.reviewedAt==='string'?{documentHash:value.legalReview.documentHash,reviewedAt:value.legalReview.reviewedAt}:null};}
export function resolveAdvertiserProfile(profile={},override={}){
 const result=emptyAdvertiserProfile();
 for(const k of fields)result[k]=text(override?.[k])||text(profile?.[k])||result[k];
 for(const k of addressFields)result.address[k]=text(override?.address?.[k])||text(profile?.address?.[k]);
 return result;
}
export function normalizeComplianceState(state){
 state.advertiserProfile=resolveAdvertiserProfile(state.advertiserProfile);
 for(const f of state.funnels||[]){f.advertiserOverride=f.advertiserOverride||{};f.publicPresentation={title:text(f.publicPresentation?.title),description:text(f.publicPresentation?.description)};f.compliance=normalizeCompliance(f.compliance);}
 return state;
}
export function detectPlaceholder(value){return !text(value)||/(?:<[^>]*>|pendente|x{3,}|exemplo|example|seudominio|meudominio|a\s*definir|preencher)/i.test(text(value));}
export function validateCNPJ(value){
 const raw=text(value);if(!/^(?:\d{14}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/.test(raw))return false;
 const digits=raw.replace(/\D/g,'');if(/^(\d)\1+$/.test(digits))return false;
 for(let size=12;size<=13;size++){let sum=0,weight=size-7;for(let i=0;i<size;i++){sum+=Number(digits[i])*weight;if(--weight===1)weight=9;}const remainder=sum%11;if(Number(digits[size])!==(remainder<2?0:11-remainder))return false;}
 return true;
}
export function normalizeWhatsApp(value){
 const raw=text(value);if(!/^\+?[\d\s().-]+$/.test(raw))return '';
 const digits=raw.replace(/\D/g,'');
 if(!/^55[1-9][0-9](?:[2-5][0-9]{7}|9[0-9]{8})$/.test(digits)||/^55\d{2}(\d)\1+$/.test(digits))return '';
 return 'https://wa.me/'+digits;
}
export function resolveLogo(value,media=[]){
 const raw=text(value);if(safeCheckoutURL(raw))return raw;
 const id=raw.startsWith('/media/')?raw.slice(7):raw;
 const asset=media.find(m=>m.id===id&&m.kind==='image'&&!m.pending&&m.status!=='deleted');
 return asset&&asset.src==='/media/'+id?asset.src:'';
}
const canonical=value=>JSON.stringify(value);
// Dados ordenados e explicitamente públicos: metadados administrativos não entram na revisão.
export function legalInputs(state,funnel){return {templateVersion:'fase2-1',advertiserProfile:resolveAdvertiserProfile(state.advertiserProfile,funnel.advertiserOverride),publicPresentation:{title:text(funnel.publicPresentation?.title),description:text(funnel.publicPresentation?.description)},compliance:(()=>{const c=normalizeCompliance(funnel.compliance);delete c.legalReview;return c;})(),product:(()=>{const p=state.products?.find(p=>p.id===funnel.productId);return p?{name:text(p.name),description:text(p.description)}:null;})(),offers:(funnel.graph?.nodes||[]).filter(n=>n.kind==='offer').map(n=>({id:n.id,title:text(n.title),checkoutUrl:text(n.checkoutUrl),cta:text(n.cta)})),pixel:{enabled:!!funnel.pixelEnabled,id:text(funnel.pixelId)}};}
// Prévia textual preparatória; persistência imutável e rotas HTML pertencem à fase de documentos.
export async function buildPublicationDocuments(state,funnel){
 const inputs=legalInputs(state,funnel),p=inputs.advertiserProfile,c=inputs.compliance;
 const identity=`${p.brandName} — ${p.legalName}${p.legalType==='PJ'?' — CNPJ '+p.cnpj:''}.`;
 const address=addressFields.map(k=>p.address[k]).filter(Boolean).join(', ');
 const documents={privacy:`Privacidade\n${identity}\nEndereço: ${address}. Contato: ${p.email}; WhatsApp: ${p.whatsapp}.\nO quiz utiliza uma sessão técnica para funcionar. Métricas de navegação e marketing devem respeitar as preferências do visitante. O checkout externo recebe os parâmetros de campanha ao abrir a oferta. Para solicitar acesso, correção ou exclusão dos seus dados, use os contatos acima.`,terms:`Termos de uso\n${identity}\n${inputs.publicPresentation.title}\n${inputs.publicPresentation.description}\n${inputs.product?.description||''}\n${inputs.offers.map(o=>o.title+': '+o.checkoutUrl).join('\n')}\nAs condições de pagamento e entrega devem ser consultadas na oferta e no checkout. ${c.educationalNotice.enabled?c.educationalNotice.text:''}`,refund:`Reembolso\n${identity}\nNas contratações a distância aplicáveis, o consumidor pode exercer o direito de arrependimento em até 7 dias, contados da assinatura ou do recebimento do produto ou serviço, conforme o art. 49 do CDC, com restituição dos valores pagos.\n${c.refund.requestInstructions}\nContato: ${p.email}; WhatsApp: ${p.whatsapp}.`};
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical({inputs,documents})));
 const documentHash=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
 return {templateVersion:inputs.templateVersion,documentHash,...documents};
}
function validEmail(value){const [local,domain,...extra]=value.split('@');return value.length<=254&&!!local&&local.length<=64&&!extra.length&&!local.startsWith('.')&&!local.endsWith('.')&&!local.includes('..')&&/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)&&!!domain&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(domain);}
export function validatePublication({state,funnel,media=[],documents}){
 const effectiveProfile=resolveAdvertiserProfile(state?.advertiserProfile,funnel?.advertiserOverride),p=effectiveProfile,issues=[],warnings=[];
 const add=(code,message,path,action='open-identity',scope='advertiser')=>issues.push({code,severity:'error',scope,path,message,action});
 const required=(value,code,label,path)=>{if(detectPlaceholder(value))add(code,'Preencha '+label+' com dados reais.',path);};
 required(p.brandName,'BRAND_REQUIRED','a marca','advertiserProfile.brandName');
 if(detectPlaceholder(p.logo)||!resolveLogo(p.logo,media))add('LOGO_REQUIRED','Selecione uma logo disponível no workspace ou uma URL HTTPS de imagem própria.','advertiserProfile.logo');
 required(p.legalName,'LEGAL_NAME_REQUIRED',p.legalType==='PF'?'o nome completo':'a razão social','advertiserProfile.legalName');
 if(p.legalType==='PF'&&p.legalName.split(/\s+/).length<2)add('PF_FULL_NAME','Informe o nome completo do responsável.','advertiserProfile.legalName');
 if(!['PJ','PF'].includes(p.legalType))add('LEGAL_TYPE','Escolha PJ ou PF.','advertiserProfile.legalType');
 if(p.legalType==='PJ'&&!validateCNPJ(p.cnpj))add('CNPJ_INVALID','Informe um CNPJ válido.','advertiserProfile.cnpj');
 if(detectPlaceholder(p.email)||!validEmail(p.email))add('EMAIL_INVALID','Informe um e-mail público válido e sem placeholders.','advertiserProfile.email');
 if(detectPlaceholder(p.whatsapp)||!normalizeWhatsApp(p.whatsapp))add('WHATSAPP_INVALID','Informe WhatsApp brasileiro com código 55 e DDD, sem placeholders.','advertiserProfile.whatsapp');
 for(const k of addressFields.filter(k=>k!=='complement'))required(p.address[k],'ADDRESS_'+k.toUpperCase(),'o endereço: '+({street:'logradouro',number:'número',district:'bairro',city:'cidade',state:'UF',zip:'CEP'})[k],'advertiserProfile.address.'+k);
 if(p.address.state&&!/^(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/.test(p.address.state))add('ADDRESS_STATE_INVALID','Informe a UF com duas letras maiúsculas.','advertiserProfile.address.state');
 if(p.address.zip&&!/^\d{5}-?\d{3}$/.test(p.address.zip))add('ADDRESS_ZIP_INVALID','Informe um CEP válido.','advertiserProfile.address.zip');
 for(const k of ['title','description'])if(detectPlaceholder(funnel?.publicPresentation?.[k]))add('PUBLIC_'+k.toUpperCase(),'Preencha '+(k==='title'?'o título':'a descrição')+' público.','publicPresentation.'+k,'open-presentation','funnel');
 issues.push(...validateCheckoutOffers(funnel?.graph||{nodes:[]}));
 if(funnel?.pixelEnabled&&!/^\d{5,25}$/.test(text(funnel.pixelId)))add('PIXEL_ID','Informe um ID válido para o Pixel ativado.','pixelId','open-settings','funnel');
 const c=normalizeCompliance(funnel?.compliance);
 if(detectPlaceholder(c.refund.requestInstructions))add('REFUND_INSTRUCTIONS','Informe como solicitar o reembolso.','compliance.refund.requestInstructions','open-policies','funnel');
 if(c.educationalNotice.enabled&&detectPlaceholder(c.educationalNotice.text))add('EDUCATIONAL_TEXT','Preencha o aviso educativo ativado.','compliance.educationalNotice.text','open-policies','funnel');
 if(!documents||!['privacy','terms','refund'].every(k=>typeof documents[k]==='string'&&!detectPlaceholder(documents[k]))||! /^[a-f0-9]{64}$/.test(documents?.documentHash||''))add('LEGAL_DOCUMENTS','Os documentos precisam ser geráveis e não conter placeholders.','compliance.legalReview','open-documents','documents');
 const reviewed=Date.parse(c.legalReview?.reviewedAt);
 if(!documents||c.legalReview?.documentHash!==documents.documentHash||!Number.isFinite(reviewed)||reviewed>Date.now())add('LEGAL_REVIEW','Revise os documentos do conjunto atual.','compliance.legalReview','open-documents','documents');
 const routes=(state?.domains||[]).filter(d=>d.enabled!==false&&!d.simulated),legal=['privacidade','termos','reembolso'];
 for(const route of routes.filter(d=>d.funnelId===funnel?.id)){
  const base=(route.path||'/').replace(/\/$/,'');
  if(routes.some(other=>other!==route&&other.hostname===route.hostname&&[base,...legal.map(s=>base+'/'+s)].includes((other.path||'/').replace(/\/$/,''))))add('LEGAL_ROUTE_CONFLICT','Uma rota legal conflita com um vínculo de domínio.','domains','open-domains','routes');
 }
 for(const own of routes.filter(d=>d.funnelId===funnel?.id))if(routes.some(other=>other!==own&&other.hostname===own.hostname&&legal.some(s=>own.path===(other.path||'/').replace(/\/$/,'')+'/'+s)))add('LEGAL_ROUTE_CONFLICT','Este vínculo ocupa uma rota legal de outro funil.','domains','open-domains','routes');
 const warn=(code,message)=>warnings.push({code,severity:'warning',scope:'funnel',path:'compliance',message,action:'open-policies'});
 if(/sa[uú]de|beb[eê]|pediatr|pets?\b|cachorro|c[aã]o\b|veterin/i.test(canonical({name:funnel?.name,description:funnel?.description,presentation:funnel?.publicPresentation,nodes:funnel?.graph?.nodes?.map(n=>n.title)}))&&!c.educationalNotice.enabled)warn('EDUCATIONAL_RECOMMENDED','Recomendamos um aviso educativo para conteúdo de saúde, bebês ou pets.');
 if(!c.metaNonAffiliation)warn('META_NON_AFFILIATION','A declaração de não afiliação à Meta é opcional.');
 warn('EDITORIAL_REVIEW','Revise alegações, depoimentos e a coerência entre vídeos, anúncio e oferta.');
 return {ready:issues.length===0,issues,warnings,effectiveProfile};
}
export function publicComplianceSnapshot(state,funnel,media){
 const p=resolveAdvertiserProfile(state.advertiserProfile,funnel.advertiserOverride);p.logo=resolveLogo(p.logo,media);p.whatsapp=normalizeWhatsApp(p.whatsapp);
 return {complianceVersion:COMPLIANCE_VERSION,advertiserProfile:p,logo:p.logo,publicPresentation:{title:text(funnel.publicPresentation?.title),description:text(funnel.publicPresentation?.description)},compliance:normalizeCompliance(funnel.compliance)};
}
// Erros de formato são diferentes de pendências de preenchimento: rascunhos vazios são válidos.
export function validateComplianceFormat(state){
 const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
 const strings=(v,keys)=>{if(!object(v))throw Error('Estrutura de identidade inválida.');for(const k of keys)if(v[k]!==undefined&&(typeof v[k]!=='string'||v[k].length>2000))throw Error('Campo de identidade inválido: '+k);};
 const profile=v=>{strings(v,fields);if(v.legalType!==undefined&&!['','PJ','PF'].includes(v.legalType))throw Error('Escolha PJ ou PF.');if(v.address!==undefined&&v.address!==null)strings(v.address,addressFields);};
 if(state.advertiserProfile!==undefined)profile(state.advertiserProfile);
 for(const f of state.funnels){
  if(f.advertiserOverride!==undefined)profile(f.advertiserOverride);
  if(f.publicPresentation!==undefined)strings(f.publicPresentation,['title','description']);
  if(f.compliance!==undefined){const c=f.compliance;if(!object(c))throw Error('Configuração de políticas inválida.');if(c.educationalNotice!==undefined){strings(c.educationalNotice,['text']);if(c.educationalNotice.enabled!==undefined&&typeof c.educationalNotice.enabled!=='boolean')throw Error('Aviso educativo inválido.');}if(c.metaNonAffiliation!==undefined&&typeof c.metaNonAffiliation!=='boolean')throw Error('Declaração de não afiliação inválida.');if(c.refund!==undefined){strings(c.refund,['requestInstructions']);if(c.refund.withdrawalDays!==undefined&&c.refund.withdrawalDays!==7)throw Error('O prazo legal de arrependimento deve ser de 7 dias.');}if(c.legalReview!==undefined&&c.legalReview!==null)strings(c.legalReview,['documentHash','reviewedAt']);}
 }
}
