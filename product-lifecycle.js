const fail=(status,code,message)=>{throw Object.assign(Error(message),{status,code});};
const wid=env=>env.workspaceId||'main';
const table=env=>wid(env)==='main'?'workspace':'account_workspaces';
function identify(productId,revision){if(typeof productId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(productId)||!Number.isSafeInteger(revision)||revision<=0)fail(422,'PRODUCT_ACTION','Identificador ou revisão do produto inválidos.');}
function assertRevision(row,revision){if(row.revision!==revision)fail(409,'REVISION_CONFLICT','Outra aba alterou seu espaço. Recarregue antes de continuar.');}
function update(env,state,revision){return env.DB.prepare('UPDATE '+table(env)+' SET data=?,revision=CASE WHEN revision=? THEN revision+1 ELSE 0 END,updated_at=unixepoch() WHERE id=?').bind(JSON.stringify(state),revision,wid(env));}
async function batch(env,statements){try{await env.DB.batch(statements);}catch{fail(409,'PRODUCT_CONFLICT','A alteração não foi concluída. Recarregue seu espaço e tente novamente.');}}
export async function listDeletedProducts(env){const r=await env.DB.prepare("SELECT product_id,deleted_at,json_extract(data,'$.product.name') name,json_array_length(data,'$.funnelIds') linked_funnels FROM deleted_products WHERE workspace_id=? ORDER BY deleted_at DESC LIMIT 100").bind(wid(env)).all();return {items:r.results};}
export async function deleteProduct(env,{productId,revision},{workspace,validateConfig}){
 identify(productId,revision);const row=await workspace(env);assertRevision(row,revision);const state=structuredClone(row.state),product=state.products.find(p=>p.id===productId);if(!product)fail(404,'PRODUCT_NOT_FOUND','Produto não encontrado neste espaço.');
 const funnelIds=state.funnels.filter(f=>f.productId===productId).map(f=>f.id);state.products=state.products.filter(p=>p.id!==productId);for(const f of state.funnels)if(f.productId===productId){f.productId='';f.revision=(f.revision||0)+1;}state.events=[];validateConfig(structuredClone(state));
 await batch(env,[update(env,state,revision),env.DB.prepare('INSERT INTO deleted_products(workspace_id,product_id,data) VALUES(?,?,?) ON CONFLICT(workspace_id,product_id) DO UPDATE SET data=excluded.data,deleted_at=unixepoch()').bind(wid(env),productId,JSON.stringify({product,funnelIds}))]);
 return {ok:true,revision:revision+1,deleted:{id:productId,name:product.name},unlinkedFunnels:funnelIds.length};
}
export async function restoreProduct(env,{productId,revision},{workspace,validateConfig}){
 identify(productId,revision);const row=await workspace(env);assertRevision(row,revision);const saved=await env.DB.prepare('SELECT data FROM deleted_products WHERE workspace_id=? AND product_id=?').bind(wid(env),productId).first();if(!saved)fail(404,'PRODUCT_NOT_FOUND','Este produto não está na sua lixeira.');
 const state=structuredClone(row.state),archive=JSON.parse(saved.data);if(state.products.some(p=>p.id===productId))fail(409,'PRODUCT_EXISTS','Já existe um produto com este identificador no seu espaço.');state.products.push(archive.product);let restoredLinks=0;
 for(const f of state.funnels)if(archive.funnelIds.includes(f.id)&&!f.productId){f.productId=productId;f.revision=(f.revision||0)+1;restoredLinks++;}state.events=[];validateConfig(structuredClone(state));if(new TextEncoder().encode(JSON.stringify(state)).length>700000)fail(422,'WORKSPACE_LIMIT','Seu espaço está grande demais para restaurar este produto.');
 await batch(env,[update(env,state,revision),env.DB.prepare('DELETE FROM deleted_products WHERE workspace_id=? AND product_id=?').bind(wid(env),productId)]);return {ok:true,revision:revision+1,productId,restoredLinks};
}