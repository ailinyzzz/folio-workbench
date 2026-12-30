export interface ThemeOptions {id:'native'|'quiet'|'ink';mode:'system'|'light'|'dark';alias:string;scope:'workbench'|'vault';}
export const QUIET_LIGHT={
 '--background-primary':'#faf9f6','--background-secondary':'#f1f0ec','--background-modifier-border':'#d8d6d0','--background-modifier-hover':'#e9e7e1',
 '--text-normal':'#2d2e2b','--text-muted':'#63645e','--text-faint':'#696a63','--text-accent':'#3b615b','--interactive-accent':'#456c65','--rw-accent':'#456c65',
 '--interactive-normal':'#f1f0ec','--interactive-hover':'#e9e7e1','--text-on-accent':'#ffffff','--background-modifier-form-field':'#faf9f6',
 '--nav-item-color':'#63645e','--nav-item-color-hover':'#2d2e2b','--nav-item-color-active':'#3b615b','--nav-item-color-selected':'#3b615b','--icon-color':'#63645e','--icon-color-hover':'#2d2e2b'
} as const;
export const QUIET_DARK={
 '--background-primary':'#252725','--background-secondary':'#2d302d','--background-modifier-border':'#484c47','--background-modifier-hover':'#373c37',
 '--text-normal':'#e4e7df','--text-muted':'#b0b7aa','--text-faint':'#9da596','--text-accent':'#b2cdc2','--interactive-accent':'#78998d','--rw-accent':'#456c65',
 '--interactive-normal':'#2d302d','--interactive-hover':'#373c37','--text-on-accent':'#ffffff','--background-modifier-form-field':'#252725',
 '--nav-item-color':'#b0b7aa','--nav-item-color-hover':'#e4e7df','--nav-item-color-active':'#b2cdc2','--nav-item-color-selected':'#b2cdc2','--icon-color':'#b0b7aa','--icon-color-hover':'#e4e7df'
} as const;
export const INK_LIGHT={...QUIET_LIGHT,
 '--background-primary':'#ffffff','--background-secondary':'#f3f4f6','--background-modifier-border':'#cbd0d8','--background-modifier-hover':'#e7e9ee',
 '--text-normal':'#191c24','--text-muted':'#555d6c','--text-faint':'#687080','--text-accent':'#283753','--interactive-accent':'#425571','--rw-accent':'#283753',
 '--interactive-normal':'#f3f4f6','--interactive-hover':'#e7e9ee','--background-modifier-form-field':'#ffffff',
 '--nav-item-color':'#555d6c','--nav-item-color-hover':'#191c24','--nav-item-color-active':'#283753','--nav-item-color-selected':'#283753','--icon-color':'#555d6c','--icon-color-hover':'#191c24'
};
export const INK_DARK={...QUIET_DARK,
 '--background-primary':'#171a21','--background-secondary':'#222630','--background-modifier-border':'#4c5260','--background-modifier-hover':'#303743',
 '--text-normal':'#eef0f5','--text-muted':'#b6bdca','--text-faint':'#9da6b7','--text-accent':'#c3d2ec','--interactive-accent':'#9fb3d2','--rw-accent':'#425571',
 '--interactive-normal':'#222630','--interactive-hover':'#303743','--background-modifier-form-field':'#171a21',
 '--nav-item-color':'#b6bdca','--nav-item-color-hover':'#eef0f5','--nav-item-color-active':'#c3d2ec','--nav-item-color-selected':'#c3d2ec','--icon-color':'#b6bdca','--icon-color-hover':'#eef0f5'
};
function palette(id:ThemeOptions['id'],dark:boolean){return id==='ink'?(dark?INK_DARK:INK_LIGHT):(dark?QUIET_DARK:QUIET_LIGHT);}
export function themeOptions(saved:any):ThemeOptions {return {id:saved?.id==='ink'?'ink':saved?.id==='quiet'?'quiet':'native',mode:['light','dark'].includes(saved?.mode)?saved.mode:'system',alias:typeof saved?.alias==='string'?saved.alias.trim().slice(0,60):'',scope:saved?.scope==='workbench'?'workbench':'vault'};}
export function applyTheme(el:HTMLElement,options:ThemeOptions){
 // Docked navigation belongs to the native sidebar surface, not the content palette.
 // In vault scope it inherits VaultTheme; in workbench scope it keeps host colors.
 const sidebar=el.classList.contains('rw-context');
 el.dataset.rwSurface='true';el.dataset.rwTheme=sidebar?'native':options.id;
 const dark=options.mode==='dark'||options.mode==='system'&&el.ownerDocument.body.classList.contains('theme-dark');
 el.dataset.rwAppearance=dark?'dark':'light';
 for(const key of Object.keys(QUIET_LIGHT))el.style.removeProperty(key);
 if(!sidebar&&options.id!=='native')for(const [key,value] of Object.entries(palette(options.id,dark)))el.style.setProperty(key,value);
}

// Runtime-only CSS variable overlay. No snippets, appearance settings or native
// theme classes are rewritten. Restore only values still owned by this overlay.
export class VaultTheme {
 private markers=new Map<HTMLElement,string|undefined>();
 private records=new Map<HTMLElement,Map<string,{before:string;priority:string;last:string}>>();
 apply(body:HTMLElement,options:ThemeOptions){
  if(options.id==='native'||options.scope!=='vault'){this.release(body);return;}
  const dark=options.mode==='dark'||options.mode==='system'&&body.classList.contains('theme-dark'),colors=palette(options.id,dark);
  if(!this.markers.has(body))this.markers.set(body,body.dataset.rwVaultTheme);
  body.dataset.rwVaultTheme=options.id;
  const variables:Record<string,string>={...colors,
   '--background-primary-alt':colors['--background-primary'],'--background-secondary-alt':colors['--background-secondary'],
   '--ribbon-background':colors['--background-secondary'],'--ribbon-background-collapsed':colors['--background-secondary'],
   '--titlebar-background':colors['--background-secondary'],'--titlebar-background-focused':colors['--background-secondary'],
   '--titlebar-text-color':colors['--text-muted'],'--titlebar-text-color-focused':colors['--text-normal'],
   '--tab-container-background':colors['--background-secondary'],'--tab-background-active':colors['--background-primary'],
   '--tab-text-color':colors['--text-muted'],'--tab-text-color-active':colors['--text-normal'],
   '--status-bar-background':colors['--background-secondary'],'--status-bar-text-color':colors['--text-muted'],
   '--scrollbar-bg':colors['--background-modifier-border'],'--scrollbar-active-thumb-bg':colors['--text-faint'],
   '--background-modifier-form-field':colors['--background-primary'],'--code-background':colors['--background-secondary'],
   '--code-normal':colors['--text-normal'],'--link-color':colors['--text-accent'],'--link-color-hover':colors['--text-normal'],
   'color-scheme':dark?'dark':'light'};
  let records=this.records.get(body);if(!records){records=new Map();this.records.set(body,records);}
  for(const [key,value] of Object.entries(variables)){
   let record=records.get(key);const current=body.style.getPropertyValue(key),priority=body.style.getPropertyPriority(key);
   if(!record){record={before:current,priority,last:''};records.set(key,record);}
   else if(current!==record.last||priority!==''){record.before=current;record.priority=priority;}
   body.style.setProperty(key,value);record.last=body.style.getPropertyValue(key);
  }
 }
 private release(body:HTMLElement){if(this.markers.has(body)){const before=this.markers.get(body);if(before===undefined)delete body.dataset.rwVaultTheme;else body.dataset.rwVaultTheme=before;this.markers.delete(body);}const records=this.records.get(body);if(!records)return;for(const [key,record] of records)if(body.style.getPropertyValue(key)===record.last&&!body.style.getPropertyPriority(key)){if(record.before)body.style.setProperty(key,record.before,record.priority);else body.style.removeProperty(key);}this.records.delete(body);}
 clear(){for(const body of [...this.records.keys()])this.release(body);}
}
