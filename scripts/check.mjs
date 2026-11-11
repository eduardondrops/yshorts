import {readdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {syncSources} from './sync-sources.mjs';
async function check(dir){
 for(const entry of await readdir(dir,{withFileTypes:true})){
  if(['.git','node_modules'].includes(entry.name))continue;
  const path=`${dir}/${entry.name}`;
  if(entry.isDirectory())await check(path);
  else if(/\.(m?js)$/.test(entry.name)){
   const result=spawnSync(process.execPath,['--check',path],{stdio:'inherit'});
   if(result.status!==0)process.exitCode=1;
  }
 }
}
await check(new URL('..',import.meta.url).pathname);
await syncSources({check:true});
