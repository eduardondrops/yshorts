import {readFile,writeFile} from 'node:fs/promises';
export const sourcePairs=['model','funnel-import','checkout','compliance','legal-pages','consent'];
export async function syncSources({check=false}={}){
 for(const name of sourcePairs){
  const source=await readFile(new URL(`../${name}.js`,import.meta.url),'utf8');
  const target=new URL(`../${name}-source.txt`,import.meta.url);
  if(check){if(source!==await readFile(target,'utf8'))throw Error(`Fonte divergente: ${name}-source.txt. Execute npm run sync-sources.`);}
  else await writeFile(target,source);
 }
}
if(process.argv[1]&&new URL(process.argv[1],'file://').href===import.meta.url)await syncSources({check:process.argv.includes('--check')});
