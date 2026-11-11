import {emptyAdvertiserProfile} from './compliance.js';
import {normalizeLoginEmail} from './email-auth.js';
import {renderLoginEmail} from './auth-email.js';
const enc=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,'0')).join('');
const fail=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const sha=async text=>hex(await crypto.subtle.digest('SHA-256',enc.encode(text)));
async function hmac(secret,value){const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',key,enc.encode(value)));}
async function equal(secret,a,b){return constantVerify(secret,a,await hmac(secret,b));}
async function constantVerify(secret,value,signature){const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);return crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g).map(x=>parseInt(x,16))),enc.encode(value));}
export async function derivePassword(password,salt){const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:100000,hash:'SHA-256'},key,256));}
async function limit(db,secret,key,time,max,window=3600){const row=await db.prepare('INSERT INTO email_auth_limits(key_hash,window_start,attempts) VALUES(?,?,1) ON CONFLICT(key_hash) DO UPDATE SET attempts=CASE WHEN window_start<=? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END RETURNING attempts').bind(await hmac(secret,key),time,time-window,time-window).first();if(row.attempts>max)fail(429,'AUTH_LIMIT','Muitas tentativas. Aguarde antes de tentar novamente.');}
export function emptyAccountWorkspace(){return {advertiserProfile:emptyAdvertiserProfile(),schemaVersion:1,currentId:null,products:[],funnels:[],media:[],domains:[],events:[]};}
export async function sessionAccount(req,env,time=Math.floor(Date.now()/1000)){
 const token=req.headers.get('Cookie')?.match(/(?:^|;\s*)ys_session=([a-f0-9]{64})(?:;|$)/)?.[1];if(!token)return null;
 const row=await env.DB.prepare('SELECT s.user_id,s.expires_at,u.email,u.workspace_id,u.role,u.status,a.enabled owner_enabled FROM admin_sessions s LEFT JOIN user_accounts u ON u.id=s.user_id LEFT JOIN admin_email_accounts a ON a.email=u.email WHERE s.token_hash=? AND s.expires_at>?').bind(await sha(token),time).first();
 if(!row)return null;if(row.user_id===null)return {userId:null,email:null,workspaceId:'main',role:'owner',publicPrefix:''};
 if(row.status!=='active'||row.role==='owner'&&row.owner_enabled!==1)return null;
 return {userId:row.user_id,email:row.email,workspaceId:row.workspace_id,role:row.role,publicPrefix:row.workspace_id==='main'?'':row.workspace_id.slice(0,12)+'-'};
}
export async function passwordLogin({db,email,password,ip,secret,time=Math.floor(Date.now()/1000)}){
 if(!secret)fail(503,'AUTH_NOT_CONFIGURED','O acesso está temporariamente indisponível.');
 email=normalizeLoginEmail(email);if(typeof password!=='string'||password.length>200)fail(400,'PASSWORD_REQUIRED','Informe sua senha.');
 await limit(db,secret,'password-ip:'+ip,time,12,300);await limit(db,secret,'password-email:'+email,time,8,300);
 const user=await db.prepare('SELECT u.*,a.enabled owner_enabled FROM user_accounts u LEFT JOIN admin_email_accounts a ON a.email=u.email WHERE u.email=?').bind(email).first();
 const derived=await derivePassword(password,user?.salt||'yshorts-dummy-password-salt');const correct=await equal(secret,derived,user?.password_hash||'0'.repeat(64));
 if(!user||!correct||user.status==='disabled'||user.role==='owner'&&user.owner_enabled!==1)fail(401,'INVALID_CREDENTIALS','E-mail ou senha incorretos.');
 if(user.status!=='active')fail(403,'EMAIL_UNVERIFIED','Confirme seu e-mail antes de entrar. Use Criar conta para reenviar a confirmação.');
 const sessionToken=random();await db.batch([db.prepare('INSERT INTO admin_sessions(token_hash,expires_at,user_id) VALUES(?,?,?)').bind(await sha(sessionToken),time+43200,user.id),db.prepare('DELETE FROM admin_sessions WHERE expires_at<?').bind(time)]);
 return {sessionToken};
}
function secureCode(){const cutoff=Math.floor(4294967296/1000000)*1000000;let n;do{n=crypto.getRandomValues(new Uint32Array(1))[0];}while(n>=cutoff);return String(n%1000000).padStart(6,'0');}
async function sendChallenge({db,user,origin,secret,apiKey,from,fetchImpl,time}){
 const latest=await db.prepare('SELECT created_at FROM signup_challenges WHERE user_id=? ORDER BY created_at DESC LIMIT 1').bind(user.id).first();if(latest&&latest.created_at>time-60)fail(429,'SIGNUP_COOLDOWN','Aguarde 60 segundos antes de pedir outro código.');
 const challengeId=crypto.randomUUID(),browserToken=random(),browserHash=await sha(browserToken),code=secureCode(),signature=await hmac(secret,challengeId+'|'+user.id+'|'+user.credential_version+'|'+code+'|'+browserHash);
 await db.batch([db.prepare('UPDATE signup_challenges SET consumed_at=? WHERE user_id=? AND consumed_at IS NULL').bind(time,user.id),db.prepare('INSERT INTO signup_challenges(id,user_id,credential_version,origin,browser_hash,code_hash,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)').bind(challengeId,user.id,user.credential_version,origin,browserHash,signature,time,time+600)]);
 const content={...renderLoginEmail(code),subject:'Confirme sua conta no yshorts'};let messageId;
 for(let attempt=0;attempt<2;attempt++){try{const response=await fetchImpl('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':'yshorts-signup/'+challengeId},body:JSON.stringify({from,to:[user.email],...content}),signal:AbortSignal.timeout(8000)});if(response.ok){messageId=(await response.json()).id;if(messageId)break;}else if(response.status!==429&&response.status<500)break;}catch{}if(attempt===0)await new Promise(resolve=>setTimeout(resolve,300));}
 if(!messageId){await db.prepare("UPDATE signup_challenges SET status='failed' WHERE id=?").bind(challengeId).run();fail(503,'EMAIL_SEND_FAILED','Não foi possível enviar a confirmação. Tente novamente em um minuto.');}
 await db.prepare("UPDATE signup_challenges SET status='sent',provider_message_id=? WHERE id=?").bind(messageId,challengeId).run();return {challengeId,browserToken,expiresAt:time+600,resendAfter:60,email:user.email};
}
export async function registerAccount({db,email,password,ip,origin,secret,apiKey,from='yshorts <onboarding@resend.dev>',fetchImpl=fetch,time=Math.floor(Date.now()/1000)}){
 if(!apiKey||!secret)fail(503,'EMAIL_NOT_CONFIGURED','A confirmação por e-mail está indisponível.');email=normalizeLoginEmail(email);
 if(typeof password!=='string'||password.length<10||password.length>200)fail(422,'PASSWORD_LENGTH','Crie uma senha com pelo menos 10 caracteres.');
 await limit(db,secret,'register-ip:'+ip,time,5);await limit(db,secret,'register-email:'+email,time,3);
 const existing=await db.prepare('SELECT * FROM user_accounts WHERE email=?').bind(email).first();if(existing&&existing.status!=='pending_email')fail(409,'ACCOUNT_EXISTS','Já existe uma conta com este e-mail. Entre para continuar.');
 if(existing){const latest=await db.prepare('SELECT created_at FROM signup_challenges WHERE user_id=? ORDER BY created_at DESC LIMIT 1').bind(existing.id).first();if(latest&&latest.created_at>time-60)fail(429,'SIGNUP_COOLDOWN','Aguarde 60 segundos antes de pedir outro código.');}
 const salt=random(),passwordHash=await derivePassword(password,salt),id=existing?.id||crypto.randomUUID(),workspaceId=existing?.workspace_id||crypto.randomUUID().replaceAll('-',''),version=random();
 if(existing){const result=await db.prepare("UPDATE user_accounts SET salt=?,password_hash=?,credential_version=? WHERE id=? AND status='pending_email'").bind(salt,passwordHash,version,id).run();if(result.meta.changes!==1)fail(409,'ACCOUNT_EXISTS','Esta conta já foi confirmada. Entre para continuar.');}
 else{try{await db.prepare("INSERT INTO user_accounts(id,email,salt,password_hash,workspace_id,credential_version) VALUES(?,?,?,?,?,?)").bind(id,email,salt,passwordHash,workspaceId,version).run();}catch{fail(409,'ACCOUNT_EXISTS','Este cadastro foi atualizado. Tente novamente.');}}
 return sendChallenge({db,user:{id,email,credential_version:version},origin,secret,apiKey,from,fetchImpl,time});
}
export async function resendRegistration({db,challengeId,browserToken,ip,origin,secret,apiKey,from='yshorts <onboarding@resend.dev>',fetchImpl=fetch,time=Math.floor(Date.now()/1000)}){
 if(typeof challengeId!=='string'||!browserToken)fail(401,'SIGNUP_INVALID','Inicie seu cadastro novamente.');
 const row=await db.prepare("SELECT c.*,u.email,u.status user_status,u.credential_version current_version FROM signup_challenges c JOIN user_accounts u ON u.id=c.user_id WHERE c.id=?").bind(challengeId).first();
 if(!row||row.user_status!=='pending_email'||row.credential_version!==row.current_version||row.origin!==origin||row.browser_hash!==await sha(browserToken))fail(401,'SIGNUP_INVALID','Inicie seu cadastro novamente.');
 await limit(db,secret,'register-ip:'+ip,time,5);await limit(db,secret,'register-email:'+row.email,time,3);
 return sendChallenge({db,user:{id:row.user_id,email:row.email,credential_version:row.credential_version},origin,secret,apiKey,from,fetchImpl,time});
}
export async function verifyRegistration({db,challengeId,code,browserToken,origin,secret,time=Math.floor(Date.now()/1000)}){
 if(typeof challengeId!=='string'||typeof code!=='string'||!/^\d{6}$/.test(code)||!browserToken)fail(401,'CODE_INVALID','Código inválido ou expirado.');
 const row=await db.prepare('SELECT c.*,u.email,u.status user_status,u.workspace_id,u.credential_version current_version FROM signup_challenges c JOIN user_accounts u ON u.id=c.user_id WHERE c.id=?').bind(challengeId).first(),browserHash=await sha(browserToken);
 if(!row||row.user_status!=='pending_email'||row.status!=='sent'||row.consumed_at!==null||row.expires_at<=time||row.origin!==origin||row.browser_hash!==browserHash||row.current_version!==row.credential_version)fail(401,'CODE_INVALID','Código inválido ou expirado.');
 const counted=await db.prepare("UPDATE signup_challenges SET attempts=attempts+1 WHERE id=? AND attempts<5 AND consumed_at IS NULL AND expires_at>? AND status='sent' RETURNING attempts").bind(challengeId,time).first();if(!counted)fail(429,'CODE_ATTEMPTS','Limite de tentativas atingido. Peça um novo código.');
 if(!await constantVerify(secret,challengeId+'|'+row.user_id+'|'+row.credential_version+'|'+code+'|'+browserHash,row.code_hash))fail(401,'CODE_INVALID','Código inválido ou expirado.');
 const sessionToken=random();try{await db.batch([
  db.prepare("UPDATE signup_challenges SET consumed_at=CASE WHEN consumed_at IS NULL AND expires_at>? AND status='sent' THEN ? ELSE -1 END WHERE id=?").bind(time,time,challengeId),
  db.prepare("UPDATE user_accounts SET status=CASE WHEN status='pending_email' AND credential_version=? THEN 'active' ELSE 'invalid' END,email_verified_at=? WHERE id=?").bind(row.credential_version,time,row.user_id),
  db.prepare('INSERT INTO account_workspaces(id,revision,data) VALUES(?,1,?)').bind(row.workspace_id,JSON.stringify(emptyAccountWorkspace())),
  db.prepare('INSERT INTO admin_sessions(token_hash,expires_at,user_id) VALUES(?,?,?)').bind(await sha(sessionToken),time+43200,row.user_id)
 ]);}catch{fail(401,'CODE_INVALID','Este código não está mais disponível. Inicie seu cadastro novamente.');}
 return {sessionToken,workspaceId:row.workspace_id};
}