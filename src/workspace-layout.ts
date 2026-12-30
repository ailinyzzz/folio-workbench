export type LayoutPreset='stacked'|'parallel';
// Obsidian's public getLayout/changeLayout serialize a JSON workspace. Only move
// native Files and our navigation leaves; keep IDs, state and all other panes.
export function arrangeWorkbenchLayout(input:any,preset:LayoutPreset,id:()=>string):any {
 const layout=JSON.parse(JSON.stringify(input));
 if(!layout.left||!Array.isArray(layout.left.children))throw Error('当前工作区未提供左侧栏');
 if(preset==='parallel'&&(!layout.right||!Array.isArray(layout.right.children)))throw Error('当前工作区未提供右侧栏');
 const nav:any[]=[],files:any[]=[];
 const collect=(n:any)=>{
  if(n.type==='tabs'){
   n.children=(n.children||[]).filter((c:any)=>{const type=c.state?.type;if(type==='folio-workbench-nav'){nav.push(c);return false;}if(type==='file-explorer'){files.push(c);return false;}return true;});
   n.currentTab=Math.max(0,Math.min(n.currentTab||0,n.children.length-1));
  }else for(const c of n.children||[])collect(c);
 };
 collect(layout.left);if(layout.right)collect(layout.right);
 const groups=(side:any)=>{const tabs:any[]=[];const scan=(n:any)=>{if(n.type==='tabs')tabs.push(n);else for(const c of n.children||[])scan(c);};scan(side);return tabs;};
 const ensure=(side:any,count:number)=>{const tabs=groups(side);while(tabs.length<count){const t={id:id(),type:'tabs',children:[],currentTab:0};side.children.push(t);tabs.push(t);}return tabs;};
 const left=ensure(layout.left,preset==='stacked'?2:1),right=preset==='parallel'?ensure(layout.right,1):[];
 const leaf=(type:string)=>({id:id(),type:'leaf',state:{type,state:{}}});
 const insert=(tabs:any,rows:any[])=>{tabs.children.push(...rows);tabs.currentTab=tabs.children.length-rows.length;};
 insert(left[0],nav.length?nav:[leaf('folio-workbench-nav')]);
 insert(preset==='parallel'?right[0]:left[left.length-1],files.length?files:[leaf('file-explorer')]);
 layout.left.collapsed=false;if(preset==='parallel')layout.right.collapsed=false;
 return layout;
}

// Old layout snapshots are retained byte-for-byte until the user chooses to restore.
export function migrateLegacyViewTypes(value:any):any {
 if(Array.isArray(value))return value.map(migrateLegacyViewTypes);
 if(!value||typeof value!=='object')return value;
 const types:Record<string,string>={'research-workbench':'folio-workbench','research-workbench-nav':'folio-workbench-nav','research-workbench-outline':'folio-workbench-outline'};
 return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,key==='type'&&typeof item==='string'?(types[item]||item):migrateLegacyViewTypes(item)]));
}
