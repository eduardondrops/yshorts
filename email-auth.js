import {renderLoginEmail} from './auth-email.js';
const enc=new TextEncoder();
const error=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};
const bytesHex=bytes=>Array.from(new Uint8Array(bytes)).map(x=>x.toString(16).padStart(2,'0')).join('');
const sha=async text=>bytesHex(await crypto.subtle.digest('SHA-256',enc.encode(text)));
const nonce=()=>bytesHex(crypto.getRandomValues(new Uint8Array(32)));
async function mac(secret,value){const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return bytesHex(await crypto.subtle.sign('HMAC',key,enc.encode(value)));}
async function compareMAC(secret,value,signature){const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);return crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g).map(s=>parseInt(s,16))),enc.encode(value));}
function secureCode(){const cutoff=Math.floor(4294967296/1000000)*1000000;let value;do{value=crypto.getRandomValues(new Uint32Array(1))[0];}while(value>=cutoff);return String(value%1000000).padStart(6,'0');}
export function normalizeLoginEmail(value){if(typeof value!=='string')error(400,'EMAIL_REQUIRED','Informe seu e-mail.');const email=value.trim().toLowerCase();if(email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email))error(400,'EMAIL_INVALID','Informe um e-mail válido.');return email;}
async function takeLimit(db,key,limit,time){const row=await db.prepare('INSERT INTO email_auth_limits(key_hash,window_start,attempts) VALUES(?,?,1) ON CONFLICT(key_hash) DO UPDATE SET attempts=CASE WHEN window_start<=? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END RETURNING attempts').bind(key,time,time-3600,time-3600).first();if(row.attempts>limit)error(429,'EMAIL_RATE_LIMIT','Muitas solicitações. Aguarde antes de pedir outro código.');}
export async function requestEmailLogin({db,email,ip,origin,apiKey,secret,from='yshorts <onboarding@resend.dev>',fetchImpl=fetch,time=Math.floor(Date.now()/1000)}){
 if(!apiKey||!secret)error(503,'EMAIL_NOT_CONFIGURED','O acesso por e-mail ainda está sendo configurado. Use sua senha.');
 email=normalizeLoginEmail(email);await takeLimit(db,await mac(secret,'ip:'+ip),15,time);await takeLimit(db,await mac(secret,'email:'+email),3,time);
 const challengeId=crypto.randomUUID(),browserToken=nonce(),expiresAt=time+600;
 const account=await db.prepare('SELECT email,last_request_at FROM admin_email_accounts WHERE email=? AND enabled=1').bind(email).first();
 if(!account)return {challengeId,browserToken,expiresAt,resendAfter:60};
 if(account.last_request_at!==null&&account.last_request_at>time-60)error(429,'EMAIL_COOLDOWN','Aguarde 60 segundos antes de pedir um novo código.');
 const code=secureCode(),browserHash=await sha(browserToken),codeHash=await mac(secret,challengeId+'|'+email+'|'+code+'|'+browserHash);
 try{await db.batch([
  db.prepare('UPDATE admin_email_accounts SET last_request_at=CASE WHEN last_request_at IS NULL OR last_request_at<=? THEN ? ELSE -1 END WHERE email=? AND enabled=1').bind(time-60,time,email),
  db.prepare('UPDATE email_login_challenges SET consumed_at=? WHERE email=? AND consumed_at IS NULL').bind(time,email),
  db.prepare('INSERT INTO email_login_challenges(id,email,origin,browser_hash,code_hash,created_at,expires_at) VALUES(?,?,?,?,?,?,?)').bind(challengeId,email,origin,browserHash,codeHash,time,expiresAt)
 ]);}catch{error(429,'EMAIL_COOLDOWN','Aguarde um pouco antes de pedir outro código.');}
 const content=renderLoginEmail(code),payload={from,to:[email],...content};let messageId;
 for(let attempt=0;attempt<2;attempt++){
  try{const response=await fetchImpl('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':'yshorts-login/'+challengeId},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
   if(response.ok){const result=await response.json();messageId=result.id;if(!messageId)throw Error('MISSING_MESSAGE_ID');break;}
   if(attempt===0&&(response.status===429||response.status>=500)){await new Promise(resolve=>setTimeout(resolve,300));continue;}
   break;
  }catch{if(attempt===0){await new Promise(resolve=>setTimeout(resolve,300));continue;}}
 }
 if(!messageId){await db.prepare("UPDATE email_login_challenges SET status='failed' WHERE id=?").bind(challengeId).run();error(503,'EMAIL_SEND_FAILED','Não conseguimos enviar o código agora. Tente novamente em um minuto ou entre com sua senha.');}
 await db.prepare("UPDATE email_login_challenges SET status='sent',provider_message_id=? WHERE id=?").bind(messageId,challengeId).run();
 // Codes and plaintext messages are never stored or logged.
 return {challengeId,browserToken,expiresAt,resendAfter:60};
}
export async function verifyEmailLogin({db,challengeId,code,browserToken,origin,secret,time=Math.floor(Date.now()/1000)}){
 if(!secret)error(503,'EMAIL_NOT_CONFIGURED','Acesso por e-mail indisponível.');
 if(typeof challengeId!=='string'||typeof code!=='string'||!/^\d{6}$/.test(code)||!browserToken)error(401,'CODE_INVALID','Código inválido ou expirado. Peça um novo código.');
 const row=await db.prepare('SELECT c.* FROM email_login_challenges c JOIN admin_email_accounts a ON a.email=c.email AND a.enabled=1 WHERE c.id=?').bind(challengeId).first();
 const browserHash=await sha(browserToken);
 if(!row||row.status!=='sent'||row.consumed_at!==null||row.expires_at<=time||row.origin!==origin||row.browser_hash!==browserHash)error(401,'CODE_INVALID','Código inválido ou expirado. Peça um novo código.');
 const counted=await db.prepare("UPDATE email_login_challenges SET attempts=attempts+1 WHERE id=? AND attempts<5 AND consumed_at IS NULL AND expires_at>? AND status='sent' RETURNING attempts").bind(challengeId,time).first();
 if(!counted)error(429,'CODE_ATTEMPTS','Limite de tentativas atingido. Peça um novo código.');
 if(!await compareMAC(secret,challengeId+'|'+row.email+'|'+code+'|'+browserHash,row.code_hash))error(401,'CODE_INVALID','Código inválido ou expirado. Confira o e-mail ou peça um novo código.');
 const sessionToken=nonce(),sessionHash=await sha(sessionToken);
 try{await db.batch([
  db.prepare("UPDATE email_login_challenges SET consumed_at=CASE WHEN consumed_at IS NULL AND expires_at>? AND attempts<=5 AND status='sent' THEN ? ELSE -1 END WHERE id=?").bind(time,time,challengeId),
  db.prepare('INSERT INTO admin_sessions(token_hash,expires_at) VALUES(?,?)').bind(sessionHash,time+43200),
  db.prepare('UPDATE admin_email_accounts SET verified_at=? WHERE email=? AND enabled=1').bind(time,row.email),
  db.prepare('DELETE FROM admin_sessions WHERE expires_at<?').bind(time)
 ]);}catch{error(401,'CODE_INVALID','Este código já foi utilizado. Peça um novo para entrar.');}
 return {sessionToken,email:row.email};
}