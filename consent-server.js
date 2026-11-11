import {digest} from './legal-pages.js';
export const NOTICE_VERSION='consent-4-1';
export const CONSENT_TTL=180*86400;
const denied=()=>({necessary:true,analytics:false,marketing:false});
export async function consentContext(req,route,db){
 const s=route.snapshot,notice=s.noticeVersion||NOTICE_VERSION,name='ys_consent_'+(await digest([route.workspaceId,s.id])).slice(0,20);
 const token=req.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
 let receipt=null;
 if(/^[a-f0-9]{64}$/.test(token||''))receipt=await db.prepare('SELECT * FROM consent_receipts WHERE workspace_id=? AND funnel_id=? AND subject_token_hash=? AND hostname=? ORDER BY created_at DESC,rowid DESC LIMIT 1').bind(route.workspaceId,s.id,await digest(token),route.hostname).first();
 const valid=receipt&&receipt.expires_at>Math.floor(Date.now()/1000)&&receipt.document_set_id===s.documentSetId&&receipt.notice_version===notice&&receipt.publication_version===s.version;
 const base=route.basePath==='/'?'':route.basePath;
 return {name,token,receipt,data:{state:valid?({accept:'accepted',reject:'rejected',customize:'customized',withdraw:'rejected'}[receipt.action]):'unknown',categories:valid?{necessary:true,analytics:!!receipt.analytics,marketing:!!receipt.marketing}:denied(),noticeVersion:notice,documentSetId:s.documentSetId||null,expiresAt:valid?receipt.expires_at:0,urls:{privacy:base+'/privacidade',terms:base+'/termos',refund:base+'/reembolso'}}};
}
export async function recordConsent(req,route,db,input){
 const c=await consentContext(req,route,db),s=route.snapshot;
 if(!s.documentSetId||input.noticeVersion!==c.data.noticeVersion||input.documentSetId!==s.documentSetId)return Response.json({...c.data,error:{code:'CONSENT_VERSION',message:'Os documentos mudaram. Confira suas preferências novamente.'}},{status:409,headers:{'Cache-Control':'no-store'}});
 if(!['accept','reject','customize','withdraw'].includes(input.action)||!input.categories||typeof input.categories.analytics!=='boolean'||typeof input.categories.marketing!=='boolean')throw Object.assign(Error('Escolha de cookies inválida.'),{status:422});
 const a=input.action,categories=a==='accept'?{necessary:true,analytics:true,marketing:true}:['reject','withdraw'].includes(a)?denied():{necessary:true,analytics:input.categories.analytics,marketing:input.categories.marketing};
 const token=/^[a-f0-9]{64}$/.test(c.token||'')?c.token:Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join(''),time=Math.floor(Date.now()/1000);
 // Limite por sujeito/escopo; nenhum IP ou agente de usuário é armazenado.
 const count=await db.prepare('SELECT count(*) AS total FROM consent_receipts WHERE subject_token_hash=? AND created_at>?').bind(await digest(token),time-60).first();
 if(count?.total>=20)throw Object.assign(Error('Aguarde um minuto para tentar novamente.'),{status:429});
 await db.prepare('INSERT INTO consent_receipts(id,workspace_id,funnel_id,publication_version,document_set_id,notice_version,subject_token_hash,hostname,action,analytics,marketing,previous_receipt_id,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),route.workspaceId,s.id,s.version,s.documentSetId,c.data.noticeVersion,await digest(token),route.hostname,a,+categories.analytics,+categories.marketing,c.receipt?.id||null,time+CONSENT_TTL).run();
 return Response.json({...c.data,state:({accept:'accepted',reject:'rejected',customize:'customized',withdraw:'rejected'})[a],categories,expiresAt:time+CONSENT_TTL},{headers:{'Cache-Control':'no-store','Set-Cookie':`${c.name}=${token}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=${CONSENT_TTL}`}});
}
export async function purgeExpiredReceipts(db){return db.prepare('DELETE FROM consent_receipts WHERE expires_at<=unixepoch()').run();}
