import {renameTarget} from './model';
export const previewKind=(extension:string)=>extension.toLowerCase()==='md'?'markdown':extension.toLowerCase()==='pdf'?'pdf':['docx','pptx','xlsx'].includes(extension.toLowerCase())?'office':'other';
export const cardFile=(extension:string)=>previewKind(extension)!=='other';
export function createTarget(parent:string,name:string,folder:boolean):string {
 const root=parent==='/'?'':parent;
 if(root.startsWith('/')||root.endsWith('/')||root.includes('\\')||root.split('/').some(p=>p==='.'||p==='..'||p.startsWith('.'))||root.includes('//'))throw Error('创建位置不是有效的 Vault 目录');
 const leaf=renameTarget(folder?'placeholder':'placeholder.md',name,!folder);return (root?root+'/':'')+leaf;
}
