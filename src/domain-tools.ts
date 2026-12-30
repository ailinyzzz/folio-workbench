import {Note,strings} from './model';
export interface TaskItem {path:string;line:number;text:string;}
export function openTasks(path:string,raw:string):TaskItem[]{
 const tasks:TaskItem[]=[];let fence='',frontmatter=raw.replace(/^\uFEFF/,'').startsWith('---\n')||raw.replace(/^\uFEFF/,'').startsWith('---\r\n'),comment=false;
 const lines=raw.replace(/^\uFEFF/,'').split(/\r?\n/);
 for(let i=0;i<lines.length;i++){
  const line=lines[i];if(frontmatter){if(i>0&&/^---\s*$/.test(line))frontmatter=false;continue;}
  if(comment){if(line.includes('-->'))comment=false;continue;}if(line.includes('<!--')){if(!line.includes('-->'))comment=true;continue;}
  const marker=line.match(/^\s{0,3}(`{3,}|~{3,})/);if(marker){if(!fence)fence=marker[1];else if(marker[1][0]===fence[0]&&marker[1].length>=fence.length)fence='';continue;}if(fence)continue;
  const task=line.match(/^\s*(?:[-*+]|\d+[.)])\s+\[ \]\s+(.+?)\s*$/);if(task)tasks.push({path,line:i+1,text:task[1]});
 }return tasks;
}
export function isoDay(input:unknown):string|undefined {
 if(typeof input!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(input))return;
 const time=Date.parse(input+'T00:00:00Z');return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===input?input:undefined;
}
export function explicitDates(notes:Note[]){
 return notes.flatMap(n=>['due','deadline','start_date','end_date'].flatMap(field=>strings(n.meta[field]).flatMap(raw=>{const date=isoDay(raw);return date?[{path:n.path,name:n.name,field,date}]:[];}))).sort((a,b)=>a.date.localeCompare(b.date)||a.path.localeCompare(b.path)||a.field.localeCompare(b.field));
}
