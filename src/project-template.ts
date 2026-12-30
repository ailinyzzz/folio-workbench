// Mirrors Research's 项目根文档 headings and metadata, without a Templater dependency.
// An empty scaffold records no inferred research facts. Creation is explicit only.
export function projectOverviewTemplate(name:string,profile:string,id:string,date:string,english=false):string {
 const quote=(s:string)=>JSON.stringify(s);
 if(profile==='writing')return ['---','id: '+quote(id),'type: project-root','domain: writing','project: '+quote(name),'created: '+quote(date),'---','','# '+name.replace(/[\r\n]/g,' '),'',english?'## Work overview':'## 作品概览','',english?'## Chapters and standalone stories':'## 章节与独立短篇','',english?'## Ideas and setting':'## 灵感与设定',''].join('\n');
 return `---\nid: ${quote(id)}\ntype: project-root\ndomain: ${profile==='education'?'education':profile==='research'?'research':'general'}\nstatus: active\nsummary: ""\nproject: ${quote(name)}\ncreated: ${quote(date)}\nupdated: ${quote(date)}\ntags: []\nrelated: []\n---\n\n# ${name.replace(/[\r\n]/g,' ')}\n\n## ${english?'Research / work question':'研究 / 工作问题'}\n\n## ${english?'Current assessment':'当前核心判断'}\n\n## ${english?'Background and evidence':'已有基础与证据'}\n\n## ${english?'Technical approach':'技术路线'}\n\n## ${english?'Current status and next validation':'当前状态与下一验证点'}\n\n## ${english?'Related documents':'相关文档'}\n`;
}
