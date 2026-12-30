export type OverviewValue=string|string[];
export type OverviewFields=Record<string,unknown>;

export const overviewLabels:Record<string,string>={
 project:'项目／作品名称',summary:'概览简介',status:'项目状态',domain:'所属领域',writing_kind:'作品类型',
 created:'创建日期',created_at:'创建日期',updated:'最后修改日期',updated_at:'最后修改日期',
 tags:'标签',related:'相关文档',owner:'负责人',source:'来源'
};

export function overviewDefaults(name:string,profile:string,date:string):OverviewFields{
 const fields:OverviewFields={project:name,summary:'',status:'active',domain:profile,created:date,updated:date,tags:[],related:[]};
 if(profile==='writing')fields.writing_kind='long';
 return fields;
}

export function legacyWorkSummary(raw:string):string{
 const body=raw.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,'');
 let level=0, fence='', result:string[]=[];
 for(const line of body.split(/\r?\n/)){
  const marker=/^\s*(```+|~~~+)/.exec(line)?.[1];
  if(marker){if(!fence)fence=marker[0];else if(fence===marker[0])fence='';if(level)result.push(line);continue;}
  if(!fence){
   const heading=/^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
   if(heading){
    if(level&&heading[1].length<=level)break;
    if(!level&&/^(作品概览|Work overview)$/i.test(heading[2])){level=heading[1].length;continue;}
   }
  }
  if(level)result.push(line);
 }
 return result.join('\n').trim();
}

export function workSummary(meta:OverviewFields,raw=''):string{
 const text=(v:unknown)=>typeof v==='string'?v.trim():'';
 return text(meta.summary)||text(meta.description)||legacyWorkSummary(raw);
}

export function overviewText(value:unknown):string|undefined{
 if(value===undefined||value===null)return '';
 if(typeof value==='string')return value;
 if(Array.isArray(value)&&value.every(x=>typeof x==='string'))return value.join('\n');
 return undefined;
}

// Only used for a newly generated template with one-line, known keys.
export function fillOverviewTemplate(template:string,changes:Record<string,OverviewValue>):string{
 const end=template.indexOf('\n---\n',4);
 if(end<0)throw Error('Invalid overview template');
 const lines=template.slice(0,end).split('\n');
 for(const [key,value] of Object.entries(changes)){
  const index=lines.findIndex(line=>line.startsWith(key+':'));
  const line=key+': '+JSON.stringify(value);
  if(index<0)lines.push(line);else lines[index]=line;
 }
 return lines.join('\n')+template.slice(end);
}
