import {storageStatus} from './storage.js';

const batchSize = 250;
const allWorkspaces = '';
const allVideos = '[]';

// Only explicit removals qualify. Pending draft placeholders do not use the old object.
// Publications, active visitor snapshots and live drafts can still play it.
const findUnreferenced = `
WITH workspaces AS (
 SELECT id,data FROM workspace
 UNION ALL SELECT id,data FROM account_workspaces
),
candidates AS MATERIALIZED (
 SELECT m.id
 FROM workspaces w, json_each(w.data,'$.hiddenMediaIds') h
 JOIN media m ON m.id=h.value AND m.workspace_id=w.id
 WHERE (?1='' OR m.workspace_id=?1)
 AND (json_array_length(?2)=0 OR m.id IN (SELECT value FROM json_each(?2)))
 AND m.kind='video' AND m.status='ready' AND m.purging_at IS NULL AND m.delete_after<=unixepoch()
 AND m.object_key='uploads/'||m.id
),
documents(data,pending) AS (
 SELECT json_extract(f.value,'$.graph'),json_extract(w.data,'$.pendingMedia')
 FROM workspaces w,json_each(w.data,'$.funnels') f
 UNION ALL SELECT json_extract(w.data,'$.products'),NULL FROM workspaces w
 UNION ALL SELECT snapshot,NULL FROM publications WHERE enabled=1
 UNION ALL SELECT snapshot,NULL FROM visitor_sessions WHERE expires_at>unixepoch()
 GROUP BY workspace_id,funnel_id,version
),
references_in_use(media_id) AS MATERIALIZED (
 SELECT CASE WHEN t.key='mediaId' THEN t.value ELSE substr(t.value,instr(t.value,'/media/')+7) END
 FROM documents d,json_tree(d.data) t
 WHERE EXISTS (SELECT 1 FROM candidates) AND t.type='text'
 AND (
  (t.key='mediaId' AND NOT EXISTS (
    SELECT 1 FROM json_each(d.pending) p
    WHERE json_extract(p.value,'$.id')=t.value AND json_extract(p.value,'$.pending')=1
  )) OR
  (t.key IN ('src','poster','image') AND instr(t.value,'/media/')>0)
 )
 UNION ALL SELECT substr(src,instr(src,'/media/')+7) FROM linked_media WHERE instr(src,'/media/')>0
)
SELECT c.id FROM candidates c WHERE NOT EXISTS (
 SELECT 1 FROM references_in_use r WHERE r.media_id=c.id OR
 substr(r.media_id,1,length(c.id)+1) IN (c.id||'?',c.id||'#')
)
ORDER BY c.id`;

const archivePlaceholdersSQL = `
WITH missing AS MATERIALIZED (
 SELECT DISTINCT a.workspace_id,a.funnel_id,m.id,m.name
 FROM deleted_funnels a,json_tree(a.data,'$.funnel.graph.nodes') node
 JOIN media m ON node.key='mediaId' AND node.value=m.id AND m.workspace_id=a.workspace_id
 WHERE m.purging_at IS NOT NULL AND (?1='' OR a.workspace_id=?1)
 AND NOT EXISTS (
  SELECT 1 FROM json_each(a.data,'$.pendingMedia') old WHERE json_extract(old.value,'$.id')=m.id
 )
)
UPDATE deleted_funnels AS a SET data=json_set(a.data,'$.pendingMedia',json((
 SELECT json_group_array(json(value)) FROM (
  SELECT value FROM json_each(a.data,'$.pendingMedia')
  UNION ALL
  SELECT json_object('id',m.id,'name','Substituir '||m.name,'kind','video','src','/media/'||m.id,
   'duration',0,'pending',json('true'),'pendingSource',json_object('pending',json('true')))
  FROM missing m WHERE m.workspace_id=a.workspace_id AND m.funnel_id=a.funnel_id
 )
)))
WHERE EXISTS (SELECT 1 FROM missing m WHERE m.workspace_id=a.workspace_id AND m.funnel_id=a.funnel_id)`;

export function videoPurgeStatements(workspaceId=allWorkspaces,idsJson=allVideos) {
 const removeHidden=(table)=>({
  sql:`UPDATE ${table}
   SET data=json_set(data,'$.hiddenMediaIds',json((
    SELECT json_group_array(h.value) FROM json_each(data,'$.hiddenMediaIds') h
    WHERE NOT EXISTS (SELECT 1 FROM media m WHERE m.id=h.value AND m.workspace_id=${table}.id AND m.purging_at IS NOT NULL)
   ))),revision=revision+1,updated_at=unixepoch()
   WHERE (?1='' OR id=?1) AND EXISTS (
    SELECT 1 FROM json_each(data,'$.hiddenMediaIds') h JOIN media m ON m.id=h.value
    WHERE m.workspace_id=${table}.id AND m.purging_at IS NOT NULL
   )`,
  params:[workspaceId],
 });
 return [
  {sql:`UPDATE media SET purging_at=unixepoch() WHERE id IN (${findUnreferenced} LIMIT ?3)`,params:[workspaceId,idsJson,batchSize]},
  {sql:archivePlaceholdersSQL,params:[workspaceId]},
  removeHidden('workspace'),
  removeHidden('account_workspaces'),
 ];
}

export const markedVideosSQL = `SELECT id,object_key,size_bytes FROM media
 WHERE purging_at IS NOT NULL AND kind='video' AND status='ready' AND object_key='uploads/'||id
 AND (?1='' OR workspace_id=?1)
 AND (json_array_length(?2)=0 OR id IN (SELECT value FROM json_each(?2)))
 ORDER BY purging_at,id LIMIT ${batchSize}`;
export const finishVideoPurgeSQL = `DELETE FROM media
 WHERE purging_at IS NOT NULL AND kind='video' AND object_key='uploads/'||id
 AND id IN (SELECT value FROM json_each(?))`;

export async function purgeRemovedVideos(env,{workspaceId=allWorkspaces,ids}={}) {
 if(!env.MEDIA)return {deleted:0,pending:0,storage:await storageStatus(env)};
 const idsJson=ids?JSON.stringify(ids):allVideos;
 await env.DB.batch(videoPurgeStatements(workspaceId,idsJson).map(({sql,params})=>env.DB.prepare(sql).bind(...params)));
 const {results:videos}=await env.DB.prepare(markedVideosSQL).bind(workspaceId,idsJson).all();
 let deleted=0;
 if(videos.length){
  try {
   await env.MEDIA.delete(videos.map(video=>video.object_key));
   const result=await env.DB.prepare(finishVideoPurgeSQL).bind(JSON.stringify(videos.map(video=>video.id))).run();
   deleted=result.meta.changes;
  } catch(error) {
   // The record continues to reserve storage until R2 confirms deletion. Repeating the delete is safe.
   console.error(JSON.stringify({code:'VIDEO_PURGE_RETRY',count:videos.length,error:String(error).slice(0,180)}));
  }
 }
 return {deleted,pending:videos.length-deleted,storage:await storageStatus(env)};
}
