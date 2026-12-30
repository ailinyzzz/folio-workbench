export function greeting(date:Date,nickname=''):string {
 const hour=date.getHours(),word=hour<5?'夜深了，早点休息':hour<11?'早上好':hour<14?'中午好':hour<18?'下午好':hour<23?'晚上好':'夜深了，早点休息';
 const name=nickname.trim();return name?`${word}，${name}`:word;
}
// Official URI handoff only; no embedded/private SearchView implementation.
export function searchURI(vault:string,query=''):string {return `obsidian://search?vault=${encodeURIComponent(vault)}&query=${encodeURIComponent(query)}`;}
export function searchEnabled(config:unknown):boolean|undefined {
 if(Array.isArray(config))return config.every(v=>typeof v==='string')?config.includes('global-search'):undefined;
 if(config&&typeof config==='object'&&typeof (config as any)['global-search']==='boolean')return (config as any)['global-search'];
}
