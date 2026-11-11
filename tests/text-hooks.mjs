import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
export async function resolve(specifier,context,next){
 if(/^[\w-]+\.(txt|html|css|svg|json)$/.test(specifier))return {url:new URL(specifier,root).href,shortCircuit:true};
 return next(specifier,context);
}
export async function load(url,context,next){
 if(/\.(txt|html|css|svg|json)$/.test(new URL(url).pathname)){
  const source=await readFile(new URL(url),'utf8');
  return {format:'module',source:`export default ${JSON.stringify(url.endsWith('.json')?JSON.parse(source):source)};`,shortCircuit:true};
 }
 return next(url,context);
}
