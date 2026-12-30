import {EntryDisplay} from './model';
export interface SharedName {path:string;title:string;origin:{scope:string;target:string;title:string};}
// The old entries are retained as provenance and independent membership/description records.
export function sharedNames(entries:EntryDisplay[],saved:unknown):SharedName[]{
 if(Array.isArray(saved))return saved.filter((x):x is SharedName=>!!x&&typeof x.path==='string'&&typeof x.title==='string'&&!!x.origin&&typeof x.origin.scope==='string'&&typeof x.origin.target==='string'&&typeof x.origin.title==='string').map(x=>({...x,origin:{...x.origin}}));
 const result:SharedName[]=[];
 const rank=(e:EntryDisplay)=>e.scope===''?0:e.scope==='@workbench-navigation'?1:2;
 for(const entry of [...entries].sort((a,b)=>rank(a)-rank(b))){
  const title=entry.title?.trim(),path=entry.destination||entry.target;
  if(title&&!result.some(x=>x.path===path))result.push({path,title,origin:{scope:entry.scope,target:entry.target,title:entry.title!}});
 }
 return result;
}
