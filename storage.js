export const STORAGE_LIMIT_BYTES=10_000_000_000;
export const STORAGE_LIMIT_MESSAGE='Limite de armazenamento atingido na Cloudflare R2 Storage.';
const failure=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};
export async function storageStatus(env){
 const row=await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN status='ready' THEN size_bytes ELSE 0 END),0) used,COALESCE(SUM(CASE WHEN status='uploading' THEN size_bytes ELSE 0 END),0) reserved FROM media").first();
 const usedBytes=Number(row.used),reservedBytes=Number(row.reserved),accountedBytes=usedBytes+reservedBytes,availableBytes=Math.max(0,STORAGE_LIMIT_BYTES-accountedBytes);
 return {ready:!!env.MEDIA,status:env.MEDIA?'ready':'pending_activation',bucket:'yshorts-media',binding:'MEDIA',limitBytes:STORAGE_LIMIT_BYTES,usedBytes,reservedBytes,accountedBytes,availableBytes,limitReached:availableBytes===0,warning:accountedBytes>=STORAGE_LIMIT_BYTES*.9,limitMessage:STORAGE_LIMIT_MESSAGE,videoLimitBytes:52428800,imageLimitBytes:5242880,maxVideoSeconds:120};
}
export async function storeMedia(env,info,body){
 if(!env.MEDIA)failure(503,'R2_NOT_READY','Ative o R2 para enviar arquivos.');
 const {id,key,kind,name,mime,size,duration=0,isPublic=false}=info;
 if(!Number.isSafeInteger(size)||size<=0)failure(422,'FILE_SIZE','Não foi possível determinar o tamanho do arquivo.');
 try{await env.DB.prepare("INSERT INTO media(id,object_key,kind,name,mime_type,size_bytes,duration,status,is_public,workspace_id) VALUES(?,?,?,?,?,?,?,'uploading',?,?)").bind(id,key,kind,name,mime,size,duration,isPublic?1:0,env.workspaceId||'main').run();}catch(error){if(String(error).includes('R2_STORAGE_LIMIT'))failure(507,'R2_STORAGE_LIMIT',STORAGE_LIMIT_MESSAGE);throw error;}
 const abort=new AbortController();
 try{
  // R2 requires a known-length stream; also rejects incomplete or oversized bodies.
  const stream=new FixedLengthStream(size);
  await Promise.all([body.pipeTo(stream.writable,{signal:abort.signal}),env.MEDIA.put(key,stream.readable,{httpMetadata:{contentType:mime}})]);
  await env.DB.prepare("UPDATE media SET status='ready' WHERE id=?").bind(id).run();
 }catch{
  abort.abort();
  // Capacity is released only after the object was successfully removed.
  try{await env.MEDIA.delete(key);await env.DB.prepare('DELETE FROM media WHERE id=?').bind(id).run();}catch{}
  failure(422,'UPLOAD_FAILED','O envio não foi concluído. Tente novamente.');
 }
 return {id,name,kind,mimeType:mime,src:'/media/'+id,poster:kind==='image'?'/media/'+id:null,duration,cloud:true,demo:false,sizeBytes:size,storage:await storageStatus(env)};
}