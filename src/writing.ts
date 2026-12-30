export const IDEAS_ROOT='99_工作台工具/灵感便签';
export type WritingKind='long'|'short-collection';
export function ideaMarkdown(text:string,association:string,title:string):string {
 return ['---','type: workbench-idea','title: '+JSON.stringify(title),'association: '+JSON.stringify(association),'---','',text].join('\n');
}
export function readIdea(raw:string){
 const match=/^---\r?\n([\s\S]*?)\r?\n---\r?\n\r?\n([\s\S]*)$/.exec(raw);if(!match||!/^type: workbench-idea\r?$/m.test(match[1]))return;
 const read=(key:string)=>{const line=match[1].split(/\r?\n/).find(s=>s.startsWith(key+': '));try{const v=JSON.parse(line?.slice(key.length+2)||'""');return typeof v==='string'?v:'';}catch{return '';}};
 return {title:read('title'),association:read('association'),text:match[2]};
}
export function reassociateIdea(raw:string,association:string):string {
 if(!readIdea(raw))throw Error('不是工作台灵感便签');
 return raw.replace(/^association: .*$/m,()=> 'association: '+JSON.stringify(association));
}
export function writingOverview(name:string,kind:WritingKind,english=false):string{
 const date=new Date().toLocaleDateString('sv-SE');
 return ['---','type: project-root','domain: writing','writing_kind: '+kind,'project: '+JSON.stringify(name),'status: active','summary: ""','created: '+JSON.stringify(date),'updated: '+JSON.stringify(date),'tags: []','related: []','---','','# '+name,'',english?'## Work overview':'## 作品概览','','## '+(english?(kind==='long'?'Chapters and optional volumes':'Standalone stories'):(kind==='long'?'章节与可选分卷':'独立短篇')),'',english?'## Ideas and setting':'## 灵感与设定',''].join('\n');
}

export type WritingRole='chapter'|'volume'|'related'|'container';
export interface WritingItem {path:string;name:string;folder:boolean;meta?:Record<string,unknown>}
export interface WritingVolume {path:string;name:string;chapters:WritingItem[]}
export interface WritingStructure {chapters:WritingItem[];volumes:WritingVolume[];related:WritingItem[]}
const leafName=(name:string)=>name.replace(/^\d+[\s_.｜-]+/,'').replace(/\.md$/i,'').trim();
const relatedName=(name:string)=>/^(?:作品)?(?:设定|角色|人物|大纲|灵感|素材|资料|附件|参考|概览|项目概览|作品简介|世界观|时间线|人物关系|草稿资料)(?:$|[\s_-]|[（(]|[\p{Script=Han}])|^(?:settings?|characters?|outline|ideas?|materials?|attachments?|references?|project[ _-]?root|overview|worldbuilding|notes?)(?:$|[\s_-])/iu.test(leafName(name));
export const volumeName=(name:string)=>/^(?:第[零一二三四五六七八九十百千万〇两廿卅卌0-9]+(?:卷|部)|[卷部][\s_-]*[零一二三四五六七八九十百千万〇两廿卅卌0-9]+|(?:volume|vol\.?|book|part)[\s_.-]*[0-9ivxlcdm]+|序卷|终卷)(?:$|[\s·：:｜_-]|[^\d])/i.test(leafName(name));
const marked=(item:WritingItem)=>String(item.meta?.writing_role??item.meta?.type??'').toLowerCase();
export function writingRole(item:WritingItem,roles:Record<string,WritingRole>):WritingRole|'container' {
 const role=marked(item);if(role==='project-root'||role==='workbench-idea')return 'related';
 if(roles[item.path])return roles[item.path];
 if(!item.folder&&['chapter','writing-chapter','manuscript','story','writing-story'].includes(role))return 'chapter';
 if(item.folder&&['volume','writing-volume'].includes(role))return 'volume';
 if(['related','setting','outline','character','idea','reference','attachment'].includes(role)||relatedName(item.name))return 'related';
 if(item.folder){if(['volume','writing-volume'].includes(role)||volumeName(item.name))return 'volume';if(/^(?:正文|章节|chapters?|manuscript|stories)$/i.test(leafName(item.name)))return 'container';return 'related';}
 return /\.md$/i.test(item.path)?'chapter':'related';
}
export function writingStructure(root:string,children:(p:string)=>WritingItem[],roles:Record<string,WritingRole>):WritingStructure {
 const result:WritingStructure={chapters:[],volumes:[],related:[]};
 const walk=(path:string,volume?:WritingVolume)=>{for(const item of children(path)){const role=writingRole(item,roles);if(marked(item)==='project-root')continue;
  if(item.folder&&role==='volume'){const group:WritingVolume={path:item.path,name:item.name,chapters:[]};result.volumes.push(group);walk(item.path,group);}
  else if(item.folder&&(role==='container'||role==='chapter'))walk(item.path,volume);
  else if(!item.folder&&role==='chapter'&&/\.md$/i.test(item.path))(volume?.chapters??result.chapters).push(item);
  else result.related.push(item);
 }};walk(root);return result;
}
/** One Han/Japanese/Korean character or one other word/number token; metadata and markup are excluded. */
export function manuscriptWords(raw:string):number {
 const body=raw.replace(/^\uFEFF?---\s*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/,'')
 .replace(/<!--[^]*?-->|%%[^]*?%%/g,'').replace(/^\s{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\s{0,3}\1\s*$/gm,'')
 .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g,'$2').replace(/\[\[([^\]]+)\]\]/g,'$1').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm,'').replace(/<[^>]+>/g,'').replace(/https?:\/\/\S+/gi,'').replace(/^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm,'').replace(/\[\^[^\]]+\]/g,'');
 const cjk=body.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length??0;
 const other=body.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu,' ').match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)?.length??0;
 return cjk+other;
}
