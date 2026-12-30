export const TIMETABLE_ROOT='99_工作台工具/课程表';
export const TIMETABLE_TYPE='workbench-timetable';
export const WEEKDAYS=['周一','周二','周三','周四','周五','周六','周日'];
const defaults=[{name:'早读',periods:0},{name:'上午',periods:4},{name:'下午',periods:4},{name:'晚上',periods:0}];

export function legacyTimetable(markdown:string){
 const split=(line:string)=>line.trim().replace(/^\||\|$/g,'').split('|').map(cell=>cell.trim());
 const lines=markdown.split(/\r?\n/);
 const tables:number[]=[];
 let fence='';
 for(const [i,line] of lines.entries()){
  const marker=/^\s*(`{3,}|~{3,})/.exec(line)?.[1];
  if(marker){if(!fence)fence=marker;else if(marker[0]===fence[0]&&marker.length>=fence.length)fence='';continue;}
  if(!fence&&split(line).join('|')==='星期|时间|课程'&&split(lines[i+1]||'').length===3&&split(lines[i+1]||'').every(cell=>/^:?-{3,}:?$/.test(cell)))tables.push(i+2);
 }
 if(tables.length!==1)return;
 const records=[];
 for(let i=tables[0];i<lines.length&&lines[i].includes('|');i++){
  const cells=split(lines[i]);
  const day=WEEKDAYS.indexOf(cells[0])+1;
  if(cells.length!==3||!day||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(cells[1])||!cells[2])return;
  records.push({day,time:cells[1],name:cells[2]});
 }
 if(!records.length)return;
 const times=[...new Set(records.map(row=>row.time))].sort();
 if(times.length>24)return;
 return {
  days:[...new Set([1,2,3,4,5,...records.map(row=>row.day)])].sort(),
  blocks:[{name:'节次',periods:times.length,times}],
  courses:records.map(({day,time,name})=>({day,block:1,start:times.indexOf(time)+1,name})),
 };
}

export function timetableGrid(meta:Record<string,unknown>,english=false){
 const configured=Array.isArray(meta.days)?meta.days:[1,2,3,4,5];
 const days=WEEKDAYS.map((label,index)=>({label,day:index+1})).filter(({day})=>configured.includes(day));
 const blocks=Array.isArray(meta.blocks)?meta.blocks:english?defaults.map((block,index)=>({...block,name:['Morning reading','Morning','Afternoon','Evening'][index]})):defaults;
 const courses=Array.isArray(meta.courses)?meta.courses:[];
 const rows=blocks.slice(0,12).flatMap((block,index)=>{
  if(!block||typeof block.name!=='string'||!block.name.trim()||!Number.isInteger(block.periods)||block.periods<1||block.periods>24)return [];
  return Array.from({length:block.periods},(_,offset)=>{
   const period=offset+1;
   const cells=days.map(({day})=>courses.flatMap(course=>{
    if(!course||course.day!==day||course.block!==index+1||!Number.isInteger(course.start)||course.start<1||typeof course.name!=='string'||!course.name.trim())return [];
    const length=Number.isInteger(course.length)&&course.length>0?course.length:1;
    return period>=course.start&&period<course.start+length?[{name:course.name,detail:typeof course.detail==='string'?course.detail:''}]:[];
   }));
   return {block:block.name,period,time:typeof block.times?.[offset]==='string'?block.times[offset]:'',cells};
  });
 });
 return {days,rows};
}

export function timetableTemplate(source?:string,imported?:ReturnType<typeof legacyTimetable>,example=false,english=false){
 const importedFields=imported?[
  'days: '+JSON.stringify(imported.days),
  'blocks:',
  ...imported.blocks.flatMap(block=>['  - name: '+JSON.stringify(english&&block.name==='节次'?'Period':block.name),'    periods: '+block.periods,'    times: '+JSON.stringify(block.times)]),
  'courses:',
  ...imported.courses.flatMap(course=>['  - day: '+course.day,'    block: '+course.block,'    start: '+course.start,'    name: '+JSON.stringify(course.name)]),
 ]:undefined;
 return [
  '---','type: '+TIMETABLE_TYPE,
  ...(source?['source: '+JSON.stringify(source)]:[]),
  ...(example?['days: [1, 2, 3, 4, 5]','blocks:','  - {name: AM, periods: 3, times: ["08:00", "09:00", "10:00"]}','courses:',english?'  - {day: 1, block: 1, start: 1, length: 2, name: Example course A}':'  - {day: 1, block: 1, start: 1, length: 2, name: 示例课程 A}',english?'  - {day: 3, block: 1, start: 2, length: 1, name: Example course B}':'  - {day: 3, block: 1, start: 2, length: 1, name: 示例课程 B}']:importedFields??[
   'days: [1, 2, 3, 4, 5]','blocks:',
   ...defaults.map(({name,periods},index)=>`  - {name: ${english?['Morning reading','Morning','Afternoon','Evening'][index]:name}, periods: ${periods}}`),
   'courses: []',
  ]),'---','',
  english?'# Weekly timetable':'# 周课表','',
  english?'days uses 1–7 for Monday through Sunday. blocks follows display order; periods of 0 hides a block.':'days 使用 1–7 表示周一至周日。blocks 按显示顺序排列，periods 为 0 时隐藏该时段。',
  english?'Set each block’s times in order. Courses use day, block (starting at 1), start (period within the block), length, name and optional detail.':'可在每个时段的 times 中依次写入节次时间。课程使用 day、block（从 1 开始）、start（时段内节次）、length、name 与可选 detail。',
  english?'Example course fields:':'课程字段示例：','',
  '```yaml','courses:',english?'  - {day: 1, block: 2, start: 1, length: 2, name: Example course, detail: Room 101}':'  - {day: 1, block: 2, start: 1, length: 2, name: 示例课程, detail: 教室 101}','```','',
  ...(source?[english?(imported?'Courses were imported from the source table. The two notes are maintained separately.':'The source field retains the original timetable. Review it before adding courses.'):(imported?'课程根据来源表格导入。两份文稿各自维护。':'来源字段保留原课表位置。请核对原文后填写课程。'),'']:[]),
 ].join('\n');
}
