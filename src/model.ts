export const ENTRIES = [
  {prefix:'00_Inbox',label:'临时资料',hint:'收集、待整理与最近新增'},
  {prefix:'01_Research Topics',label:'研究课题',hint:'研究主线、文献与实验'},
  {prefix:'02_Work Notes',label:'工作资料',hint:'工作项目、通用资料与现场记录'}
] as const;
// Personal exclusions belong to each Vault's saved data, never the release.
export const DEFAULT_EXCLUDES:string[] = [];
export type Meta = Record<string, unknown>;
export interface Note {path:string;name:string;meta:Meta;tags:string[];}
export function strings(v:unknown):string[] {
  if(Array.isArray(v)) return v.flatMap(strings);
  if(typeof v==='string') return v ? [v] : [];
  if(typeof v==='number'||typeof v==='boolean') return [String(v)];
  return [];
}
export const value = (v:unknown) => strings(v).join(' · ');
export const under = (path:string, root:string) => path===root || path.startsWith(root+'/');
export function activeNavigation(page:{kind:string;path?:string},folders:string[]):string {
 if(page.kind!=='path')return page.kind;
 const match=folders.filter(p=>page.path&&under(page.path,p)).sort((a,b)=>b.length-a.length)[0];
 return match?'path:'+match:'home';
}
export function allowed(path:string, excludes:string[]=DEFAULT_EXCLUDES):boolean {
  const parts=path.split('/');
  if(parts.some(p=>p.startsWith('.') || /^(node_modules|copilot|cache|caches|dist)$/i.test(p))) return false;
  if(parts.some(p=>/账号|密码|口令|密钥|凭据|credentials|secrets|api[-_ ]?key|password|\.env/i.test(p))) return false;
  return !excludes.filter(Boolean).some(p=>under(path,p.replace(/\\/g,'/').replace(/\/$/,'')));
}
export function entryRoots(folders:string[]):(string|undefined)[] {
  return ENTRIES.map(e=>folders.filter(p=>!p.includes('/')&&(p===e.prefix||p.startsWith(e.prefix+'｜')||p.startsWith(e.prefix+' '))).sort()[0]);
}
export function projectPath(path:string, roots:(string|undefined)[]):string|undefined {
  const p=path.split('/');
  if(roots[1] && p[0]===roots[1] && p.length>=2) return p.slice(0,2).join('/');
  if(roots[2] && p[0]===roots[2] && p.length>=4 && /^01[ _]Projects(?:[ ｜]|$)/.test(p[2])) return p.slice(0,4).join('/');
}
export function rootCandidates(project:string, notes:Note[]):Note[] {
  const score=(n:Note) => {
    if(value(n.meta.type)==='project-root') return 0;
    if(/project[ _]root/i.test(n.name)) return 1;
    if(/^00[ _｜].*(项目总览|项目概览|项目主页|课题总览)/.test(n.name)) return 2;
    return 99;
  };
  return notes.filter(n=>under(n.path,project)&&score(n)<99).sort((a,b)=>score(a)-score(b)||a.path.split('/').length-b.path.split('/').length||a.path.localeCompare(b.path));
}
export function projectStatus(path:string, root?:Note):string {
  // An explicit archived folder must never reappear as active due to an old root's YAML.
  if(/归档|archived/i.test(path.split('/').slice(-1)[0]||'')) return 'archived';
  return value(root?.meta.status)||'未标注';
}
export const inactive=(status:string)=>['archived','completed','paused','deprecated'].includes(status);
export function title(n:Note):string { return value(n.meta.title)||n.name; }
export function matches(n:Note,query:string):boolean {
  const hay=[n.path,title(n),value(n.meta.summary),value(n.meta.project),value(n.meta.domain),value(n.meta.type),...n.tags].join(' ').toLocaleLowerCase();
  return query.trim().toLocaleLowerCase().split(/\s+/).every(s=>hay.includes(s));
}
export function remapPath(path:string,oldPath:string,newPath:string):string {
  return under(path,oldPath)?newPath+path.slice(oldPath.length):path;
}
export interface Visit {path:string;at:number;}
export function visit(list:Visit[],path:string,now=Date.now()):Visit[] {return [{path,at:now},...list.filter(v=>v.path!==path)].slice(0,40);}

export interface ManualCard {scope:string;target:string;}
// Utility roots remain in global navigation; users may pin them manually at home.
export const homeFolder = (path:string,research=true) => path!=='99_工作台工具'&&(!research||!/^(90_Templates|98_Tools|99_Archive)(?:[ ｜]|$)/.test(path));
// Automatic cards retain directory order; manual cards follow insertion order.
export function cardTargets(scope:string,automatic:string[],manual:ManualCard[]):string[] {
 return [...new Set([...automatic,...manual.filter(c=>c.scope===scope).map(c=>c.target)])];
}
export function inboxCandidate(root:string,index:number):string {
 root=root.replace(/^\/+|\/+$/g,'');return `${root?root+'/':''}未命名${index ? ' '+index : ''}.md`;
}

export interface EntryDisplay {scope:string;target:string;hidden?:boolean;title?:string;description?:string;destination?:string;}
export interface PagePreference {scope:string;mode:'cards'|'list';content?:'all'|'documents'|'folders';sort?:'name'|'display-name'|'real-name'|'created'|'modified'|'custom';direction?:'asc'|'desc';order?:string[];}
export interface Selection {scope:string;target:string;}
// Only conventional two-digit sorting prefixes are removed. Dates, model and
// sample identifiers (2026-07, PI-LIG, 01-A, 12 inch...) retain their meaning.
export function displayName(name:string):string {
 return name.replace(/^(?:0\d|9\d)(?:_|\s+)(?=[^\d\s-])/, '');
}
export function navigationConfig(saved:any):{entries:EntryDisplay[];views:PagePreference[];selections:Selection[]} {
 const pair=(x:any)=>x&&typeof x.scope==='string'&&typeof x.target==='string';
 return {
  entries:Array.isArray(saved?.entries)?saved.entries.filter(pair).map((x:any)=>({scope:x.scope,target:x.target,...(typeof x.hidden==='boolean'?{hidden:x.hidden}:{}),...(typeof x.title==='string'?{title:x.title}:{}),...(typeof x.description==='string'?{description:x.description}:{}),...(typeof x.destination==='string'?{destination:x.destination}:{})})):[],
  views:Array.isArray(saved?.views)?saved.views.filter((x:any)=>x&&typeof x.scope==='string'&&['cards','list'].includes(x.mode)).map((x:any)=>{const {scope,mode,content,sort,direction,order,...extra}=x;return {...extra,scope:x.scope,mode:x.mode,...(['all','documents','folders'].includes(x.content)?{content:x.content}:{}),...(['name','display-name','real-name','created','modified','custom'].includes(x.sort)?{sort:x.sort}:{}),...(['asc','desc'].includes(x.direction)?{direction:x.direction}:{}),...(Array.isArray(x.order)?{order:[...new Set(x.order.filter((p:any)=>typeof p==='string'&&p.length>0))]}:{})};}):[],
  selections:Array.isArray(saved?.selections)?saved.selections.filter(pair).map((x:any)=>({scope:x.scope,target:x.target})):[]
 };
}
export function visibleTargets(scope:string,automatic:string[],manual:ManualCard[],entries:EntryDisplay[]):string[] {
 return cardTargets(scope,automatic,manual).filter(target=>!entries.some(e=>e.scope===scope&&e.target===target&&e.hidden));
}

export interface BrowseItem {path:string;key?:string;name:string;folder:boolean;sortName?:string;realName?:string;ctime?:number;mtime?:number;}
export const orderKey=(item:BrowseItem)=>item.key??item.path;
// Unknown/hidden IDs retain their slots. Newly discovered items follow saved
// ones in natural name order. Only real delete events remove saved identities.
export function manualOrder(items:BrowseItem[],saved:string[]=[],compareName?:(a:string,b:string,sensitivity:Intl.CollatorOptions['sensitivity'])=>number):string[] {
 return [...new Set([...saved,...browseItems(items,{sort:'name'},compareName).map(orderKey)])];
}
export function moveDisplayOrder<T extends BrowseItem>(items:T[],saved:string[],key:string,delta:-1|1,compareName?:(a:string,b:string,sensitivity:Intl.CollatorOptions['sensitivity'])=>number):string[] {
 const order=manualOrder(items,saved,compareName),item=items.find(x=>orderKey(x)===key);
 if(!item)return order;
 const peers=browseItems(items.filter(x=>x.folder===item.folder),{sort:'custom',order},compareName),at=peers.findIndex(x=>orderKey(x)===key),other=peers[at+delta];
 if(other){const a=order.indexOf(key),b=order.indexOf(orderKey(other));[order[a],order[b]]=[order[b],order[a]];}
 return order;
}
export function browseItems<T extends BrowseItem>(items:T[],preference:Partial<PagePreference>,compareName?:(a:string,b:string,sensitivity:Intl.CollatorOptions['sensitivity'])=>number):T[] {
 const direction=preference.direction==='desc'?-1:1,sort=preference.sort||'name';
 const ranks=new Map((preference.order||[]).map((key,i)=>[key,i]));
 return items.filter(x=>preference.content==='documents'?!x.folder:preference.content==='folders'?x.folder:true).sort((a,b)=>{
  if(sort==='custom'){const diff=(ranks.get(orderKey(a))??Infinity)-(ranks.get(orderKey(b))??Infinity);if(diff&&!Number.isNaN(diff))return diff;}
  if(sort==='created'||sort==='modified'){const av=sort==='created'?a.ctime:a.mtime,bv=sort==='created'?b.ctime:b.mtime;const validA=typeof av==='number'&&Number.isFinite(av)&&av>0,validB=typeof bv==='number'&&Number.isFinite(bv)&&bv>0;if(validA!==validB)return validA?-1:1;if(validA&&validB&&av!==bv)return (av!-bv!)*direction;}
  const name=(x:BrowseItem)=>sort==='real-name'?(x.realName||x.path.split('/').pop()||x.name):sort==='display-name'?x.name:(x.sortName||x.name);
  const sensitivity=sort==='real-name'||sort==='display-name'?'base':'variant';return (compareName?compareName(name(a),name(b),sensitivity):name(a).localeCompare(name(b),'zh-CN',{numeric:true,sensitivity}))*(sort==='custom'?1:direction)||a.path.localeCompare(b.path);
 });
}

// Validate a leaf name before handing a real rename to Obsidian FileManager.
export function renameTarget(path:string,input:string,file:boolean):string {
 if(!path||!path.replace(/\//g,''))throw Error('库根目录不能重命名');
 let name=input.trim();
 if(!name||name==='.'||name==='..'||/[\\/:*?"<>|\x00-\x1f]/.test(name)||/[. ]$/.test(input)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name))throw Error('名称无效：请使用单个合法名称，不含路径、保留名称或末尾空格和句点');
 if(name.length>240)throw Error('名称过长');
 if(file&&/\.md$/i.test(path)&&!name.toLowerCase().endsWith('.md'))name+='.md';
 if(file&&!/\.md$/i.test(path)&&!/\.[^./]+$/.test(name)){const ext=/\.[^./]+$/.exec(path)?.[0];if(ext)name+=ext;}
 const parent=path.includes('/')?path.slice(0,path.lastIndexOf('/'))+'/':'';return parent+name;
}

// A drop supplies a directory, never an arbitrary replacement path. Keep these
// guards shared by drag feedback, the move picker and the final mutation.
export function moveTarget(source:string,destination:string,folder:boolean):string {
 if(!source||source==='/'||source.startsWith('/')||source.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('库根目录不能移动');
 const parent=destination==='/'?'':destination;
 if(parent.startsWith('/')||parent.endsWith('/')||parent.includes('\\')||parent.split('/').some(p=>p==='.'||p==='..')||parent.includes('//'))throw Error('目标目录无效');
 if(folder&&under(parent.toLocaleLowerCase(),source.toLocaleLowerCase()))throw Error('不能把文件夹移入自身或其子目录');
 return (parent?parent+'/':'')+source.slice(source.lastIndexOf('/')+1);
}
