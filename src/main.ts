import {tr,englishUI,formatUI,uiError,setUILanguage} from './i18n';
import {manuscriptCompare} from './manuscript-order';
import {WritingItem, WritingRole, writingStructure, manuscriptWords, volumeName, IDEAS_ROOT,WritingKind,ideaMarkdown,readIdea,reassociateIdea,writingOverview} from './writing';
import {SharedName,sharedNames} from './shared-names';
import {HomeGrid,homeGrid,moveWidget,WidgetSize} from './home-grid';
import {uniformCardSize} from './card-layout';
import {App, ItemView, MarkdownView, Notice, Platform, Plugin, PluginSettingTab, Setting, TFile, TFolder, WorkspaceLeaf, getAllTags, debounce, Component, MarkdownRenderer, FuzzySuggestModal, parseLinktext, Modal, Menu, setTooltip, setIcon, addIcon, removeIcon, FileSystemAdapter,Events} from 'obsidian';
import {allowed, DEFAULT_EXCLUDES, ENTRIES, entryRoots, inactive, matches, Note, projectPath, projectStatus, remapPath, rootCandidates, strings, title, under, value, Visit, visit, ManualCard, inboxCandidate, homeFolder, displayName, navigationConfig, visibleTargets, EntryDisplay, PagePreference, Selection, browseItems, renameTarget, moveTarget, activeNavigation, moveDisplayOrder} from './model';
import {workbenchOptions, WorkbenchOptions, QUICK_ITEMS, QuickKind, NavigationGroup, GroupOrder, navigationItems, inScope, availableHomeModules, HomeModule, TOOL_ITEMS, defaultTools, ToolKind} from './preferences';
import {projectOverviewTemplate} from './project-template';
import {overviewLabels,overviewDefaults,overviewText,workSummary,fillOverviewTemplate,OverviewFields,OverviewValue} from './overview';
import {previewNavigation} from './preview-navigation';
import {bindMobileViewport} from './mobile-viewport';
import {ENTRY_INFO_ICON,REAL_RENAME_ICON,FOLIO_ICONS} from './workbench-icons';
import {WelcomeToast,welcomeSession} from './welcome';
import {greeting,searchURI,searchEnabled} from './presentation';
import {applyTheme,VaultTheme} from './theme';
import {arrangeWorkbenchLayout,migrateLegacyViewTypes} from './workspace-layout';
import {openTasks,explicitDates} from './domain-tools';
import {TIMETABLE_ROOT,TIMETABLE_TYPE,WEEKDAYS,legacyTimetable,timetableGrid,timetableTemplate} from './timetable';
import {OFFICE_FALLBACK} from './file-preview-note';
import {createTarget,previewKind,cardFile} from './file-actions';
import {DESKTOP_CHANGED,desktopAvailable,requestDesktop,DesktopAction} from './desktop-protocol';
import {HELP_GUIDE, RELEASE_HISTORY, EN_HELP_GUIDE, EN_RELEASE_HISTORY} from './help';

const MAIN='folio-workbench', NAV='folio-workbench-nav', OUTLINE='folio-workbench-outline';
const NAV_SCOPE='@workbench-navigation';
type Page={kind:'home'|'path'|'recent'|'favorites'|'domains'|'tags'|'search'|'other'|'quick'|'tools';path?:string;query?:string;field?:string;workspace?:string};
type DeleteTicket={file:TFile|TFolder;path:string;signature:string;count:number};
interface Data extends WorkbenchOptions {mobileWorkbenchState?:unknown;generatedDefaults?:{name:boolean;description:boolean;welcome:boolean};sharedNames:SharedName[];homeGrid:HomeGrid;version:number; favorites:string[];recent:Visit[];excludes:string[];cards:ManualCard[];entries:EntryDisplay[];views:PagePreference[];selections:Selection[];profile:'research'|'generic'|'education'|'writing';home:{title:string;description:string};newNoteFolder?:string;timetablePath?:string;researchRoots?:(string|undefined)[];documentsCollapsed:boolean;documentGroupsCollapsed:Record<string,boolean>;}
const defaultData=():Data=>({...workbenchOptions({}),sharedNames:[],homeGrid:homeGrid(undefined),version:7,profile:'generic',home:{title:tr('工作台'),description:'浏览目录，接续文档。'},favorites:[],recent:[],cards:[],entries:[],views:[],selections:[],documentsCollapsed:false,documentGroupsCollapsed:{},excludes:[...DEFAULT_EXCLUDES]});
function localizedGreeting(now:Date,nickname:string){const base=greeting(now,'');nickname=nickname.trim();return tr(base)+(nickname?(base===tr(base)?'，':', ')+nickname:'');}
const labeledWritingRoot=(n:Note)=>value(n.meta.type)==='project-root'&&(value(n.meta.domain)==='writing'||!!value(n.meta.writing_kind));
const compare=(a:{name:string},b:{name:string})=>a.name.localeCompare(b.name,'zh-CN',{numeric:true});
function button(el:HTMLElement,label:string,fn:()=>unknown,cls='rw-button'):HTMLButtonElement {
 const b=el.createEl('button',{text:label,cls}); b.type='button'; b.addEventListener('click',e=>{e.stopPropagation();Promise.resolve(fn()).catch(e=>{console.error('[Research Workbench]',e);new Notice(tr('工作台操作未完成，请重试。'));});}); return b;
}
function workbenchMenu(){const menu=new Menu();if(Platform.isMobile){const dom=(menu as Menu&{dom?:HTMLElement}).dom;dom?.classList.add('rw-workbench-menu');}return menu;}
let tipSequence=0;
function withLeadingIcon(b:HTMLButtonElement,icon:string){const glyph=b.createEl('span',{cls:'rw-leading-icon',attr:{'aria-hidden':'true'}});setIcon(glyph,icon);b.prepend(glyph);return b;}
function iconButton(el:HTMLElement,label:string,icon:string,fn:()=>unknown,cls=''){
 const b=button(el,'',fn,'rw-button rw-icon-button '+cls);b.dataset.icon=icon;setIcon(b,icon);if(!b.querySelector('svg')){setIcon(b,'list');b.dataset.icon='list';}b.setAttribute('aria-label',label);b.title=label;setTooltip(b,label,{placement:'top'});return b;
}
function actionTip(b:HTMLButtonElement,text:string,component:Component){
 text=tr(text);b.title=text;setTooltip(b,text,{placement:'top'});let tip:HTMLElement|undefined;
 const hide=()=>{tip?.remove();tip=undefined;b.removeAttribute('aria-describedby');};
 b.addEventListener('focus',()=>{hide();const doc=b.ownerDocument,win=doc.defaultView!;tip=doc.body.createDiv({cls:'rw-focus-tooltip',text,attr:{role:'tooltip',id:'rw-tip-'+(++tipSequence)}});b.setAttribute('aria-describedby',tip.id);const rect=b.getBoundingClientRect();tip.style.maxWidth=Math.min(320,win.innerWidth-16)+'px';tip.style.left=Math.max(8,Math.min(rect.left,win.innerWidth-tip.offsetWidth-8))+'px';tip.style.top=Math.max(8,rect.top-tip.offsetHeight-8)+'px';});
 b.addEventListener('blur',hide);component.register(hide);
}

export default class ResearchWorkbench extends Plugin {
 data:Data=defaultData(); notes:Note[]=[]; roots:(string|undefined)[]=[]; currentFile:TFile|null=null; contextPath='';
 private unloading=false;layoutReady=false;openingWorkbench=false;welcomeSession=welcomeSession(this.app);private themeObserver?:MutationObserver;private ribbonEl?:HTMLElement;private layoutRibbonEl?:HTMLElement;
 private notesByPath=new Map<string,Note>();
 private manuscriptCounts=new Map<string,{mtime:number;size:number;count:number}>();
 private dialogs=new Set<Modal>();
 private vaultTheme=new VaultTheme();
 modalOpened(dialog:Modal){this.dialogs.add(dialog);applyTheme(dialog.contentEl,this.data.theme);}
 modalClosed(dialog:Modal){this.dialogs.delete(dialog);}
 private writeQueue:Promise<void>=Promise.resolve();
 private refresh=debounce(()=>this.reindex(),200,true);
 async onload(){
  const saved=await this.loadData();setUILanguage(saved?.uiLanguage);
  if(!Platform.isMobile)this.registerEvent((this.app.workspace as Events).on(DESKTOP_CHANGED,()=>this.renderAll()));
  this.data={...defaultData(),...saved};
  this.data.homeGrid=homeGrid(saved?.homeGrid);
  this.data.favorites=Array.isArray(saved?.favorites)?saved.favorites.filter((x:unknown)=>typeof x==='string'):[];
  this.data.recent=Array.isArray(saved?.recent)?saved.recent.filter((x:Visit)=>x&&typeof x.path==='string'&&typeof x.at==='number').slice(0,40):[];
  this.data.excludes=Array.isArray(saved?.excludes)?saved.excludes.filter((x:unknown)=>typeof x==='string'):DEFAULT_EXCLUDES.slice();
  this.data.version=7;this.data.documentsCollapsed=saved?.documentsCollapsed===true;Object.assign(this.data,navigationConfig(saved));
  this.data.documentGroupsCollapsed=Object.fromEntries(Object.entries(saved?.documentGroupsCollapsed&&typeof saved.documentGroupsCollapsed==='object'&&!Array.isArray(saved.documentGroupsCollapsed)?saved.documentGroupsCollapsed:{}).filter(([,v])=>typeof v==='boolean')) as Record<string,boolean>;
  const detected=entryRoots(this.app.vault.getRoot().children.filter(f=>f instanceof TFolder).map(f=>f.path)).filter(Boolean).length>=2;
  this.data.profile=['research','generic','education','writing'].includes(saved?.profile)?saved.profile:detected?'research':'generic';
  this.data.home={title:typeof saved?.home?.title==='string'&&saved.home.title.trim()?saved.home.title.trim():tr(this.research?'科研工作台':'工作台'),description:typeof saved?.home?.description==='string'?saved.home.description:tr(this.research?'从资料进入问题，从项目继续研究。':'浏览目录，接续文档。')};
  Object.assign(this.data,workbenchOptions(saved,this.data.home.title,Platform.isMobile,this.data.profile));
  this.data.generatedDefaults={name:saved?.generatedDefaults?.name===true||!saved?.workbenchName&&!saved?.home?.title,description:saved?.generatedDefaults?.description===true||typeof saved?.home?.description!=='string',welcome:saved?.generatedDefaults?.welcome===true||typeof saved?.welcome?.text!=='string'};
  if(this.data.generatedDefaults.name)this.data.workbenchName=this.data.home.title=tr(this.research?'科研工作台':'工作台');
  if(this.data.generatedDefaults.description)this.data.home.description=tr(this.research?'从资料进入问题，从项目继续研究。':'浏览目录，接续文档。');
  if(this.data.generatedDefaults.welcome)this.data.welcome.text=tr('欢迎回来，继续手边的事。');
  this.themeObserver=new MutationObserver(()=>this.refreshAppearance());this.themeObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
  this.refreshAppearance();this.register(()=>this.vaultTheme.clear());
  if(!Array.isArray(saved?.excludes)&&!this.research)this.data.excludes=[];
  this.data.newNoteFolder=typeof saved?.newNoteFolder==='string'?saved.newNoteFolder:undefined;
  this.data.researchRoots=Array.isArray(saved?.researchRoots)?[0,1,2].map(i=>typeof saved.researchRoots[i]==='string'?saved.researchRoots[i]:undefined):undefined;
  this.data.cards=Array.isArray(saved?.cards)?saved.cards.filter((c:ManualCard)=>c&&typeof c.scope==='string'&&typeof c.target==='string'):[];
  if(!Array.isArray(saved?.navigation?.pinned))this.data.navigation.pinned=[...new Set(this.data.cards.filter(c=>c.scope===''&&c.target.includes('/')&&this.app.vault.getAbstractFileByPath(this.entry('',c.target)?.destination||c.target) instanceof TFolder).map(c=>c.target))];
  if(!saved?.navigation?.orders?.pinned)this.data.navigation.orders.pinned={sort:'custom',direction:'asc',order:[...this.data.navigation.pinned]};
  if(saved?.navigation?.independentEntries!==true){
   const roots=this.children('').filter(f=>f instanceof TFolder).map(f=>f.path);
   const pins=this.data.navigation.pinned;
   for(const key of new Set([...roots,...pins,...this.data.navigation.otherFolders])){
    const entry=this.entry('',key)||this.entry('/',key);
    if(entry&&!this.entry(NAV_SCOPE,key))this.data.entries.push({...entry,scope:NAV_SCOPE});
   }
  }
  this.data.sharedNames=sharedNames(this.data.entries,saved?.sharedNames);
  for(const [id,svg] of Object.entries(FOLIO_ICONS))addIcon(id,svg);this.register(()=>Object.keys(FOLIO_ICONS).forEach(removeIcon));
  this.registerView(MAIN,leaf=>new WorkbenchView(leaf,this));
  this.registerView(NAV,leaf=>new ContextView(leaf,this));
  this.ribbonEl=this.addRibbonIcon('panels-top-left',this.data.workbenchName,()=>this.open());
  if(!Platform.isMobile)this.layoutRibbonEl=this.addRibbonIcon('panel-left-open',tr('应用工作台布局'),()=>this.desktopLayout());
  this.registerLocalizedCommands();
  this.addSettingTab(new WorkbenchSettings(this.app,this));
  this.registerEvent(this.app.workspace.on('file-open',f=>{
   if(f?.extension==='md'&&this.isAllowed(f.path)){this.currentFile=f;this.contextPath=this.contextFor(f.path);this.track(f.path);}
   else if(f){this.currentFile=null;this.contextPath='';}
   this.syncNavigationSelection();
  }));
  // Focus happens before pointer click. Refresh only selection attributes here;
  // rebuilding the sidebar detaches its pressed button and consumes input.
  this.registerEvent(this.app.workspace.on('active-leaf-change',()=>{this.addNoteActions();this.syncNavigationSelection();for(const leaf of this.app.workspace.getLeavesOfType(MAIN))if(leaf.view instanceof WorkbenchView)leaf.view.syncReadableWidth();}));
  // Obsidian 1.16 emits this event when its native readable-line setting changes.
  const vaultConfigEvents=this.app.vault as typeof this.app.vault&{on(name:'config-changed',callback:(key:string)=>void):ReturnType<App['vault']['on']>};
  this.registerEvent(vaultConfigEvents.on('config-changed',key=>{if(key==='readableLineLength')for(const leaf of this.app.workspace.getLeavesOfType(MAIN))if(leaf.view instanceof WorkbenchView)leaf.view.syncReadableWidth();}));
  this.registerEvent(this.app.metadataCache.on('changed',()=>this.refresh()));
  this.registerEvent(this.app.metadataCache.on('resolved',()=>this.refresh()));
  this.registerEvent(this.app.vault.on('create',()=>this.refresh()));
  this.registerEvent(this.app.vault.on('modify',f=>{this.manuscriptCounts.delete(f.path);if(this.data.profile!=='generic'&&f instanceof TFile&&f.extension==='md')this.refresh();}));
  this.registerEvent(this.app.vault.on('rename',(f,old)=>{
   const renameOverviewPaths=f instanceof TFolder&&f.name!==old.split('/').pop()?this.overviewsBeforeRename(old):[];
   this.data.writingOverviewLinks=Object.fromEntries(Object.entries(this.data.writingOverviewLinks).map(([p,v])=>[remapPath(p,old,f.path),remapPath(v,old,f.path)]));this.data.ideaLinks=Object.fromEntries(Object.entries(this.data.ideaLinks).map(([p,v])=>[remapPath(p,old,f.path),v?remapPath(v,old,f.path):'']));this.data.projectFolders=this.data.projectFolders.map(p=>remapPath(p,old,f.path));this.data.projectHidden=this.data.projectHidden.map(p=>remapPath(p,old,f.path));this.data.projectOverviewLinks=Object.fromEntries(Object.entries(this.data.projectOverviewLinks).map(([p,v])=>[remapPath(p,old,f.path),remapPath(v,old,f.path)]));
   this.manuscriptCounts.clear();this.data.writingWorks=this.data.writingWorks.map(p=>remapPath(p,old,f.path));this.data.writingRoles=Object.fromEntries(Object.entries(this.data.writingRoles).map(([p,v])=>[remapPath(p,old,f.path),v]));
   this.data.favorites=this.data.favorites.map(p=>remapPath(p,old,f.path)).filter(p=>this.isAllowed(p));
   this.data.recent=this.data.recent.map(v=>({...v,path:remapPath(v.path,old,f.path)})).filter(v=>this.isAllowed(v.path));
   this.data.cards=this.data.cards.map(c=>({scope:remapPath(c.scope,old,f.path),target:remapPath(c.target,old,f.path)}));
   this.data.sharedNames=this.data.sharedNames.map(c=>({...c,path:remapPath(c.path,old,f.path)}));
   this.data.entries=this.data.entries.map(c=>({...c,scope:remapPath(c.scope,old,f.path),target:remapPath(c.target,old,f.path),...(c.destination?{destination:remapPath(c.destination,old,f.path)}:{})}));
   this.data.views=this.data.views.map(c=>({...c,scope:remapPath(c.scope,old,f.path),...(c.order?{order:[...new Set(c.order.map(p=>remapPath(p,old,f.path)))]}:{})}));
   this.data.selections=this.data.selections.map(c=>({scope:remapPath(c.scope,old,f.path),target:remapPath(c.target,old,f.path)}));
   this.data.navigation.hiddenOther=this.data.navigation.hiddenOther.map(p=>remapPath(p,old,f.path));
   this.data.navigation.pinned=this.data.navigation.pinned.map(p=>remapPath(p,old,f.path));
   for(const order of Object.values(this.data.navigation.orders))if(order.order)order.order=[...new Set(order.order.map(p=>remapPath(p,old,f.path)))];
   this.data.navigation.otherFolders=this.data.navigation.otherFolders.map(p=>remapPath(p,old,f.path));
   if(typeof this.data.timetablePath==='string')this.data.timetablePath=remapPath(this.data.timetablePath,old,f.path);
   this.data.documentGroupsCollapsed=Object.fromEntries(Object.entries(this.data.documentGroupsCollapsed).map(([p,v])=>[remapPath(p,old,f.path),v]));
   if(this.data.researchRoots)this.data.researchRoots=this.data.researchRoots.map(p=>p?remapPath(p,old,f.path):undefined);this.roots=this.roots.map(p=>p?remapPath(p,old,f.path):undefined);
   if(this.data.newNoteFolder)this.data.newNoteFolder=remapPath(this.data.newNoteFolder,old,f.path);this.contextPath=remapPath(this.contextPath,old,f.path);
   for(const leaf of this.app.workspace.getLeavesOfType(MAIN)){if(leaf.view instanceof WorkbenchView)leaf.view.remap(old,f.path);}
   void this.save();this.refresh();
   if(f instanceof TFolder&&renameOverviewPaths.length){const path=f.path;this.overviewSync=this.overviewSync.catch(()=>{}).then(async()=>{for(const root of renameOverviewPaths)await this.syncOverviewName(path,remapPath(root,old,path));}).catch(e=>{new Notice(uiError(e));});}
  }));
  this.registerEvent(this.app.vault.on('delete',f=>{
   this.data.writingOverviewLinks=Object.fromEntries(Object.entries(this.data.writingOverviewLinks).filter(([p,v])=>!under(p,f.path)&&!under(v,f.path)));this.data.ideaLinks=Object.fromEntries(Object.entries(this.data.ideaLinks).filter(([p])=>!under(p,f.path)).map(([p,v])=>[p,v&&under(v,f.path)?'':v]));this.data.projectFolders=this.data.projectFolders.filter(p=>!under(p,f.path));this.data.projectHidden=this.data.projectHidden.filter(p=>!under(p,f.path));this.data.projectOverviewLinks=Object.fromEntries(Object.entries(this.data.projectOverviewLinks).filter(([p,v])=>!under(p,f.path)&&!under(v,f.path)));
   this.manuscriptCounts.clear();this.data.writingWorks=this.data.writingWorks.filter(p=>!under(p,f.path));this.data.writingRoles=Object.fromEntries(Object.entries(this.data.writingRoles).filter(([p])=>!under(p,f.path)));
   this.data.favorites=this.data.favorites.filter(p=>!under(p,f.path));this.data.recent=this.data.recent.filter(v=>!under(v.path,f.path));
   this.data.cards=this.data.cards.filter(c=>!under(c.scope,f.path)&&!under(c.target,f.path));
   this.data.sharedNames=this.data.sharedNames.filter(c=>!under(c.path,f.path));
   this.data.entries=this.data.entries.filter(c=>!under(c.scope,f.path)&&!under(c.target,f.path));for(const e of this.data.entries)if(e.destination&&under(e.destination,f.path))delete e.destination;
   this.data.views=this.data.views.filter(c=>!under(c.scope,f.path)).map(c=>({...c,...(c.order?{order:c.order.filter(p=>!under(p,f.path))}:{})}));this.data.selections=this.data.selections.filter(c=>!under(c.scope,f.path)&&!under(c.target,f.path));
   this.data.navigation.hiddenOther=this.data.navigation.hiddenOther.filter(p=>!under(p,f.path));
   this.data.navigation.otherFolders=this.data.navigation.otherFolders.filter(p=>!under(p,f.path));
   this.data.navigation.pinned=this.data.navigation.pinned.filter(p=>!under(p,f.path));
   for(const order of Object.values(this.data.navigation.orders))if(order.order)order.order=order.order.filter(p=>!under(p,f.path));
   this.data.documentGroupsCollapsed=Object.fromEntries(Object.entries(this.data.documentGroupsCollapsed).filter(([p])=>!under(p,f.path)));
   for(const leaf of this.app.workspace.getLeavesOfType(MAIN))if(leaf.view instanceof WorkbenchView)leaf.view.removePath(f.path);
   if(this.currentFile&&under(this.currentFile.path,f.path))this.currentFile=null;
   void this.save();this.refresh();
  }));
  this.app.workspace.onLayoutReady(()=>{
   this.layoutReady=true;
   // During a cold start the Vault root may still be empty in onload(). Only
   // infer a profile after layout readiness; saved explicit choices stay intact.
   if(!['research','generic','education','writing'].includes(saved?.profile)){
    this.data.profile=entryRoots(this.app.vault.getRoot().children.filter(f=>f instanceof TFolder).map(f=>f.path)).filter(Boolean).length>=2?'research':'generic';if(!Array.isArray(saved?.tools))this.data.tools=defaultTools(this.data.profile);
    if(!saved?.home?.title)this.data.home.title=tr(this.research?'科研工作台':'工作台');
    if(!saved?.home?.title&&!saved?.workbenchName)this.data.workbenchName=this.data.home.title;
    if(typeof saved?.home?.description!=='string')this.data.home.description=tr(this.research?'从资料进入问题，从项目继续研究。':'浏览目录，接续文档。');
    if(!Array.isArray(saved?.excludes))this.data.excludes=this.research?[...DEFAULT_EXCLUDES]:[];
   }
   for(const leaf of this.app.workspace.getLeavesOfType(MAIN)){leaf.setPinned(true);if(leaf.view instanceof WorkbenchView)leaf.view.validateStartup();}
   this.reindex();void this.save();const f=this.app.workspace.getActiveFile();if(f?.extension==='md'&&this.isAllowed(f.path)){this.currentFile=f;this.contextPath=this.contextFor(f.path);this.track(f.path);}this.renderSidebars();this.addNoteActions();void this.initializeNavigation(!saved||!Object.keys(saved).length).catch(e=>{console.error('[Workbench initial navigation]',e);new Notice(tr('首次导航布局未能准备，可在工作台设置中应用布局。'));});});
 }
 onunload(){this.unloading=true;this.statsEpoch++;this.themeObserver?.disconnect();this.vaultTheme.clear();for(const leaf of this.app.workspace.getLeavesOfType(MAIN))if(leaf.view instanceof WorkbenchView) {this.rememberMobileState(leaf.view);leaf.view.clearWelcome();leaf.view.clearGreeting();leaf.view.clearCardDescriptions();leaf.view.clearTreeDirection();leaf.view.clearCardLayout();leaf.view.clearMobileViewport(true);}for(const dialog of [...this.dialogs])dialog.close();this.dialogs.clear();this.locateEpoch++;this.refresh.cancel();this.locatedRow?.removeClass('rw-native-located');this.app.workspace.getLeavesOfType('file-explorer').forEach(l=>l.view.containerEl.querySelectorAll('.rw-native-located').forEach(e=>e.removeClass('rw-native-located')));}
 private registerLocalizedCommands(){
  this.addCommand({id:'open',name:tr('打开工作台'),callback:()=>this.open()});
  this.addCommand({id:'navigation-settings',name:tr('导航设置'),callback:()=>new NavigationSettings(this.app,this).open()});
  this.addCommand({id:'quick-new-note',name:tr('在固定位置快捷新建文稿'),callback:()=>this.createInboxNote()});
  this.addCommand({id:'help',name:tr('使用说明'),callback:()=>new HelpModal(this.app,this).open()});
  this.addCommand({id:'context',name:tr('返回当前项目 / 目录'),callback:()=>this.resume()});
  this.addCommand({id:'desktop-layout',name:tr('布置桌面导航：左上工作台、左下文件'),callback:()=>this.desktopLayout()});
  this.addCommand({id:'favorite',name:tr('收藏 / 取消收藏当前笔记'),checkCallback:checking=>{const f=this.app.workspace.getActiveFile();if(!f||!this.isAllowed(f.path))return false;if(!checking)void this.favorite(f.path);return true;}});
 }
 async changeUILanguage(language:Data['uiLanguage']){
  this.data.uiLanguage=language;setUILanguage(language);const defaults=this.data.generatedDefaults;
  if(defaults?.name)this.data.workbenchName=this.data.home.title=tr(this.research?'科研工作台':'工作台');
  if(defaults?.description)this.data.home.description=tr(this.research?'从资料进入问题，从项目继续研究。':'浏览目录，接续文档。');
  if(defaults?.welcome)this.data.welcome.text=tr('欢迎回来，继续手边的事。');
  if(this.ribbonEl)setTooltip(this.ribbonEl,this.data.workbenchName);if(this.layoutRibbonEl)setTooltip(this.layoutRibbonEl,tr('应用工作台布局'));
  if(typeof this.removeCommand==='function'){for(const id of ['open','navigation-settings','quick-new-note','help','context','desktop-layout','favorite'])this.removeCommand(id);this.registerLocalizedCommands();}
  await this.save();
  for(const leaf of this.app.workspace.getLeavesOfType(MAIN))if(leaf.view instanceof WorkbenchView){const view=leaf.view as WorkbenchView&{titleEl?:HTMLElement};if(view.titleEl?.classList.contains('view-header-title'))view.titleEl.textContent=this.data.workbenchName;const header=leaf as WorkspaceLeaf&{updateHeader?:()=>void};try{header.updateHeader?.();}catch{/* Optional native tab refresh. */}}
  this.renderAll();
 }
 get research(){return this.data.profile==='research';}
 async setWorkbenchName(name:string){
  if(this.data.generatedDefaults)this.data.generatedDefaults.name=false;this.data.workbenchName=name.trim()||tr('工作台');await this.save();
  if(this.ribbonEl)setTooltip(this.ribbonEl,this.data.workbenchName);
  // Public setViewState refreshes native headers; keep the complete browsing state.
  for(const leaf of this.app.workspace.getLeavesOfType(MAIN))if(leaf.view instanceof WorkbenchView){
   await leaf.setViewState({type:MAIN,state:leaf.view.getState(),pinned:true});
   // Some desktop versions keep the native tab/window title cached for a
   // same-type state update. Guard this optional host refresh; never replace
   // the view or change focus to refresh it.
   const header=leaf as WorkspaceLeaf&{updateHeader?:()=>void};
   if(typeof header.updateHeader==='function')try{header.updateHeader();}catch{ /* public state update remains valid */ }
   // ItemView's own header is initialized only once by the host. Update only
   // this view's verified title element, without rebuilding its reading DOM.
   const view=leaf.view as WorkbenchView&{titleEl?:HTMLElement};
   if(view.titleEl?.classList.contains('view-header-title')&&view.containerEl.contains(view.titleEl))view.titleEl.textContent=this.data.workbenchName;
  }
  const workspace=this.app.workspace as typeof this.app.workspace&{updateTitle?:()=>void};
  if(typeof workspace.updateTitle==='function')try{workspace.updateTitle();}catch{ /* title refresh is optional */ }
  this.renderAll();
 }
 async setNavigationOrder(group:NavigationGroup,patch:Partial<GroupOrder>){
  if(patch.sort==='home'){const home=this.preference('');patch={...patch,sort:home.sort||'real-name',direction:home.direction||'asc',order:home.order?[...home.order]:undefined};}
  const previous=this.data.navigation.orders[group];
  if(patch.sort==='custom'&&previous.sort!=='custom'&&!patch.order)patch.order=this.navigationGroups(true)[group].map(e=>e.key);
  this.data.navigation.orders[group]={...previous,...patch};await this.save();this.renderSidebars();
 }
 async moveNavigation(key:string,delta:-1|1,group:'workbench'|'pinned'='workbench'){
  const items=this.navigationGroups(true)[group],order=items.map(e=>e.key),at=order.indexOf(key),to=at+delta;
  if(at<0||to<0||to>=order.length)return;
  [order[at],order[to]]=[order[to],order[at]];
  await this.setNavigationOrder(group,{sort:'custom',order});
 }
 async setQuickHidden(kind:QuickKind,hidden:boolean){this.data.navigation.hiddenQuick=this.data.navigation.hiddenQuick.filter(k=>k!==kind);if(hidden)this.data.navigation.hiddenQuick.push(kind);await this.save();this.renderSidebars();}
 async setOtherHidden(path:string,hidden:boolean){this.data.navigation.hiddenOther=this.data.navigation.hiddenOther.filter(p=>p!==path);if(hidden)this.data.navigation.hiddenOther.push(path);await this.save();Platform.isMobile?this.renderAll():this.renderSidebars();}
 async pinFolder(path:string){
  if(!(this.app.vault.getAbstractFileByPath(path) instanceof TFolder)||!this.isAllowed(path)||path===this.app.vault.getRoot().path)return;
  const pins=this.data.navigation.pinned;
  if(pins.some(key=>(this.entry(NAV_SCOPE,key)?.destination||key)===path))return;
  if(pins.length>=5){new Notice(tr('常驻入口最多添加 5 个，可添加到其他目录。'));return;}
  pins.push(path);
  await this.save();this.renderAll();
 }
 async addOtherFolder(path:string){
  if(!(this.app.vault.getAbstractFileByPath(path) instanceof TFolder)||!this.isAllowed(path)||path===this.app.vault.getRoot().path)return;
  const key=this.navigationGroups(true).other.find(entry=>entry.path===path)?.key??path;
  const folders=this.data.navigation.otherFolders;
  if(!folders.includes(key))folders.push(key);
  await this.setOtherHidden(key,false);
 }
 async removeOtherFolder(path:string){
  this.data.navigation.otherFolders=this.data.navigation.otherFolders.filter(key=>key!==path);
  await this.save();this.renderAll();
 }
 editOverview(path:string){
  const folder=this.managedFile(path);if(!(folder instanceof TFolder)||!this.project(path))throw Error(tr('当前目录不是可用项目'));
  new OverviewEditor(this.app,this,path).open();
 }
 private overviewSync:Promise<void>=Promise.resolve();
 private overviewsBeforeRename(path:string){
  const links=[this.data.projectOverviewLinks[path],this.data.writingOverviewLinks[path]].filter((v):v is string=>!!v);
  const candidates=rootCandidates(path,this.notes),legacyOwner=projectPath(path,this.roots);
  const direct=candidates.find(n=>n.path.slice(0,n.path.lastIndexOf('/'))===path);
  const foundation=legacyOwner===path?candidates.find(n=>{const parent=n.path.slice(0,n.path.lastIndexOf('/'));return parent!==path&&/^01[ _｜-]*(?:Foundation|基础)/i.test(parent.split('/').pop()||'')&&!this.data.projectFolders.includes(parent);}):undefined;
  if(!links.length){if(direct&&(!legacyOwner||legacyOwner===path||!/^01[ _｜-]*(?:Foundation|基础)/i.test(path.split('/').pop()||'')||this.data.projectFolders.includes(path)))links.push(direct.path);else if(foundation)links.push(foundation.path);}
  return [...new Set(links)];
 }
 overviewShared(path:string,rootPath:string){
  const owners=new Set([...Object.entries(this.data.projectOverviewLinks),...Object.entries(this.data.writingOverviewLinks)].filter(([folder,value])=>value===rootPath&&this.app.vault.getAbstractFileByPath(folder) instanceof TFolder&&this.isAllowed(folder)).map(([folder])=>folder));
  const file=this.app.vault.getAbstractFileByPath(rootPath),parent=file?.parent;
  if(parent&&parent!==this.app.vault.getRoot()){
   const note=this.note(rootPath)||{path:rootPath,name:file instanceof TFile?file.basename:file!.name,meta:file instanceof TFile?this.app.metadataCache.getFileCache(file)?.frontmatter||{}:{},tags:[]};
   if(rootCandidates(parent.path,[note]).length){
    const owner=projectPath(parent.path,this.roots);
    owners.add(owner&&owner!==parent.path&&/^01[ _｜-]*(?:Foundation|基础)/i.test(parent.name)&&!this.data.projectFolders.includes(parent.path)?owner:parent.path);
   }
  }
  return [...owners].some(owner=>owner!==path);
 }
 private async syncOverviewName(path:string,rootPath:string){
  const folder=this.app.vault.getAbstractFileByPath(path),file=this.app.vault.getAbstractFileByPath(rootPath);
  if(!(folder instanceof TFolder)||!(file instanceof TFile)||file.extension!=='md'||!this.isAllowed(path)||!this.isAllowed(rootPath)||this.overviewShared(path,rootPath))return;
  const meta=this.app.metadataCache.getFileCache(file)?.frontmatter;
  if(meta?.project===folder.name||meta?.project!=null&&typeof meta.project!=='string'||typeof this.app.fileManager.processFrontMatter!=='function')return;
  await this.app.fileManager.processFrontMatter(file,frontmatter=>{if(folder.path!==path||file.path!==rootPath||this.overviewShared(path,rootPath))throw Error(tr('概览关联已变化，请重新打开。'));if(frontmatter.project==null||typeof frontmatter.project==='string')frontmatter.project=folder.name;});
 }
 overviewDates(path:string,root?:Note,meta:OverviewFields=root?.meta||{}){
  const overviews=new Set([...Object.values(this.data.projectOverviewLinks),...Object.values(this.data.writingOverviewLinks),root?.path]);
  const files=this.app.vault.getMarkdownFiles().filter(f=>{
   if(overviews.has(f.path)||!under(f.path,path)||!this.isAllowed(f.path))return false;
   const note=this.note(f.path);return !note||!rootCandidates(path,[note]).length;
  });
  const max=files.reduce((n,f)=>Math.max(n,Number.isFinite(f.stat.mtime)?f.stat.mtime:0),0);
  const earliest=files.reduce((n,f)=>f.stat.ctime>0&&Number.isFinite(f.stat.ctime)?Math.min(n,f.stat.ctime):n,Infinity);
  const format=(n:number)=>Number.isFinite(n)&&n>0?new Date(n).toLocaleDateString('sv-SE'):'';
  const created=value(meta.created)||value(meta.created_at)||format(this.folderStats.get(path)?.ctime||earliest);
  const previous=value(meta.updated)||value(meta.updated_at);const latest=max?(previous.includes('T')?new Date(max).toISOString():format(max)):'';
  return {created,modified:latest||value(meta.updated)||value(meta.updated_at)||created,latest,mtime:max};
 }
 async saveOverview(path:string,profile:Data['profile'],rootPath:string|undefined,original:OverviewFields,changes:Record<string,OverviewValue>){return this.mutate(async()=>{
  const folder=this.managedFile(path);
  if(!(folder instanceof TFolder)||this.data.profile!==profile||!this.project(path)||this.root(path)?.path!==rootPath)throw Error(tr('概览关联已变化，请重新打开。'));
  if(rootPath){
   const shared=this.overviewShared(path,rootPath),dates=this.overviewDates(path,this.root(path),original);
   if(!shared){
    if(original.project!==folder.name&&(original.project==null||typeof original.project==='string'))changes.project=folder.name;
    const createdKey=Object.prototype.hasOwnProperty.call(original,'created_at')&&!Object.prototype.hasOwnProperty.call(original,'created')?'created_at':'created';
    if(!value(original[createdKey])&&!(createdKey in changes)&&dates.created)changes[createdKey]=dates.created;
    const updatedKey=Object.prototype.hasOwnProperty.call(original,'updated_at')&&!Object.prototype.hasOwnProperty.call(original,'updated')?'updated_at':'updated';
    if(dates.latest&&original[updatedKey]!==dates.latest&&(original[updatedKey]==null||typeof original[updatedKey]==='string'))changes[updatedKey]=dates.latest;
   }
   const file=this.managedFile(rootPath);if(!(file instanceof TFile)||file.extension!=='md')throw Error(tr('概览关联已变化，请重新打开。'));
   if(Object.keys(changes).length)await this.app.fileManager.processFrontMatter(file,meta=>{
    if(folder.path!==path||file.path!==rootPath||this.root(path)?.path!==rootPath||this.overviewShared(path,rootPath)!==shared)throw Error(tr('概览关联已变化，请重新打开。'));
    for(const key of Object.keys(changes))if(JSON.stringify(meta[key])!==JSON.stringify(original[key]))throw Error(tr('概览属性已变化，请重新打开。'));
    Object.assign(meta,changes);
   });
   this.reindex();return rootPath;
  }
  let target=path+'/00_Project Root.md',index=0;while(this.app.vault.getAbstractFileByPath(target))target=path+`/00_Project Root ${++index}.md`;
  const date=new Date().toLocaleDateString('sv-SE');
  const template=profile==='writing'?writingOverview(folder.name,'long',englishUI()):projectOverviewTemplate(folder.name,profile,crypto.randomUUID(),date,englishUI());
  changes.project=folder.name;const latest=this.overviewDates(path).latest;if(latest)changes.updated=latest;
  const file=await this.app.vault.create(target,fillOverviewTemplate(template,changes));
  // Explicitly link the new file until the metadata cache catches up.
  if(profile==='writing')this.data.writingOverviewLinks[path]=file.path;else this.data.projectOverviewLinks[path]=file.path;
  await this.save();this.reindex();return file.path;
 });}
 async orderPinned(key:string,delta:-1|1|0){
  if(!this.data.navigation.pinned.includes(key))return;
  if(delta!==0){await this.moveNavigation(key,delta,'pinned');return;}
  this.data.navigation.pinned=this.data.navigation.pinned.filter(p=>p!==key);await this.save();this.renderSidebars();
 }
 refreshAppearance(){if(this.unloading)return;this.vaultTheme.apply(document.body,this.data.theme);document.querySelectorAll<HTMLElement>('[data-rw-surface]').forEach(el=>applyTheme(el,this.data.theme));for(const leaf of this.app.workspace.getLeavesOfType(MAIN))if(leaf.view instanceof WorkbenchView)leaf.view.syncReadableWidth();}
 async openNativeSearch(query=''){
  let enabled:boolean|undefined;try{enabled=searchEnabled(JSON.parse(await this.app.vault.adapter.read(this.app.vault.configDir+'/core-plugins.json')));}catch{}
  if(enabled!==true){new Notice(enabled===false?tr('原生 Search 已关闭；可在核心插件设置中自行启用。当前提供工作台快速定位。'):tr('暂无法确认原生 Search 状态；当前提供工作台快速定位。'));this.openQuick('search','',query);return false;}
  window.open(searchURI(this.app.vault.getName(),query));return true;
 }
 openQuick(kind:QuickKind,scope='',query=''){new QuickAccessModal(this.app,this,kind,scope,query).open();}
 openPluginSettings(){const settings=(this.app as any).setting;settings?.open();settings?.openTabById(MAIN);}
 openTool(kind:'tasks'|'timeline'|'timetable'|'ideas'|'works',scope=''){
  if(kind==='ideas'||kind==='works'){new WritingToolModal(this.app,this,kind,scope).open();return;}
  new DomainToolsModal(this.app,this,kind).open();
 }
 async createIdea(text:string,association='',title=''){return this.mutate(async()=>{
  if(this.data.profile!=='writing'||!text.trim())throw Error(tr('请输入灵感正文'));
  if(association)this.managedFile(association);
  for(const directory of ['99_工作台工具',IDEAS_ROOT]){
   if(!this.isAllowed(directory))throw Error(tr('灵感目录已排除'));
   const existing=this.app.vault.getAbstractFileByPath(directory);
   if(existing instanceof TFolder)continue;if(existing)throw Error(tr('灵感目录与现有文件冲突'));await this.app.vault.createFolder(directory);
  }
  const path=IDEAS_ROOT+'/Idea-'+crypto.randomUUID()+'.md';await this.app.vault.create(path,ideaMarkdown(text,association,title.trim()));this.reindex();return path;
 });}
 async changeIdeaAssociation(path:string,association:string){return this.mutate(async()=>{
  if(Object.prototype.hasOwnProperty.call(this.data.ideaLinks,path)){this.managedFile(path);if(association)this.managedFile(association);this.data.ideaLinks[path]=association;await this.save();return path;}if(!under(path,IDEAS_ROOT))throw Error(tr('不是灵感便签目录'));const file=this.managedFile(path);
  if(!(file instanceof TFile))throw Error(tr('不是灵感便签'));if(association)this.managedFile(association);
  await this.app.vault.process(file,raw=>reassociateIdea(raw,association));return path;
 });}
 async createWritingWork(parent:string,name:string,kind:WritingKind){return this.mutate(async()=>{
  if(this.data.profile!=='writing'||!['long','short-collection'].includes(kind))throw Error(tr('请选择写作类型'));
  const folder=parent?this.managedFile(parent):this.app.vault.getRoot();if(!(folder instanceof TFolder))throw Error(tr('选择作品文件夹的位置'));
  const path=createTarget(parent,name,true);if(!this.isAllowed(path)||this.app.vault.getAllLoadedFiles().some(f=>f.path.toLowerCase()===path.toLowerCase()))throw Error(tr('目标不可用或已存在'));
  await this.app.vault.createFolder(path);this.data.writingWorks.push(path);await this.save();try{await this.app.vault.create(path+'/00_Project Root.md',writingOverview(name,kind,englishUI()));}finally{this.reindex();}return path;
 });}
 async registerIdea(path:string,association=''){const file=this.managedFile(path);if(!(file instanceof TFile)||file.extension!=='md')return;if(association)this.managedFile(association);if(under(path,IDEAS_ROOT)&&readIdea(await this.app.vault.cachedRead(file)))return;if(!Object.prototype.hasOwnProperty.call(this.data.ideaLinks,path)){this.data.ideaLinks[path]=association;await this.save();}}
 async writingIdeas(scope=''){
  const results:{path:string;title:string;association:string;text:string}[]=[];
  for(const file of this.app.vault.getMarkdownFiles().filter(f=>(under(f.path,IDEAS_ROOT)||Object.prototype.hasOwnProperty.call(this.data.ideaLinks,f.path))&&this.isAllowed(f.path))){
   try{const raw=await this.app.vault.cachedRead(file);const linked=Object.prototype.hasOwnProperty.call(this.data.ideaLinks,file.path);const idea=linked?{title:this.label(file.path),association:this.data.ideaLinks[file.path],text:raw}:readIdea(raw);if(idea&&(!scope||idea.association===scope||under(idea.association,scope)))results.push({path:file.path,...idea});}catch{/* unreadable files remain untouched */}
  }return results;
 }
 private refreshHomeWidgets(){
  for(const leaf of this.app.workspace.getLeavesOfType(MAIN)){
   const view=leaf.view;if(!(view instanceof WorkbenchView)||view.page.kind!=='home')continue;
   const top=view.contentEl.scrollTop,positions=new Map(Array.from(view.contentEl.querySelectorAll<HTMLElement>('.rw-home-module')).map(el=>[el.dataset.module,el.scrollTop]));
   view.render();view.contentEl.scrollTop=top;
   for(const el of Array.from(view.contentEl.querySelectorAll<HTMLElement>('.rw-home-module')))el.scrollTop=positions.get(el.dataset.module)||0;
  }
 }
 async reorderWidget(source:HomeModule,target:HomeModule,after=false){
  this.data.homeModules=moveWidget(this.data.homeModules,source,target,after);await this.save();this.refreshHomeWidgets();
 }
 async resizeWidget(key:HomeModule,size:WidgetSize){
  this.data.homeGrid.sizes[key]=size;await this.save();this.refreshHomeWidgets();
 }
 async setHome(title:string,description:string){if(this.data.generatedDefaults)this.data.generatedDefaults.description=false;this.data.home={title:title.trim()||tr('工作台'),description};await this.save();this.renderAll();}
 resolveEntry(path:string,scope?:string){
  const parent=scope??(path.includes('/')?path.slice(0,path.lastIndexOf('/')):'');
  const home=this.data.entries.find(e=>e.scope===''&&(e.destination||e.target)===path);
  const manual=this.data.cards.find(c=>c.scope===''&&(this.entry('',c.target)?.destination||c.target)===path);
  const file=this.app.vault.getAbstractFileByPath(path),automatic=file instanceof TFolder&&file.parent===this.app.vault.getRoot()&&homeFolder(path,this.research);
  if(home)return home;
  const local=this.data.entries.find(e=>e.scope===file?.parent?.path&&(e.destination||e.target)===path)||this.data.entries.find(e=>e.scope===parent&&(e.destination||e.target)===path);
  if(manual)return local||{scope:'',target:manual.target};if(local)return local;
  const mapped=this.data.entries.find(e=>e.scope!==NAV_SCOPE&&e.destination===path);if(mapped)return mapped;
  return automatic?{scope:'',target:path}:{scope:parent,target:path};
 }
 private mutationQueue:Promise<unknown>=Promise.resolve();
 private locateEpoch=0;
 private locatedRow?:HTMLElement;
 private mutate(operation:()=>Promise<string>):Promise<string>{const next=this.mutationQueue.catch(()=>{}).then(operation);this.mutationQueue=next;return next;}
 private managedFile(path:string){if(!path||path.startsWith('/')||path.includes('\\')||path.includes(':')||path.split('/').some(p=>!p||p==='.'||p==='..'))throw Error(tr('真实对象路径无效'));const f=this.app.vault.getAbstractFileByPath(path);if(!(f instanceof TFile||f instanceof TFolder)||f===this.app.vault.getRoot()||f.path!==path||!f.path||!this.isAllowed(path))throw Error(tr('此位置不能执行文稿或目录管理'));return f;}
 browseChildren(scope:string,showInactive=true){
  const items=this.children(scope).filter(f=>this.app.vault.getAbstractFileByPath(f.path)===f).filter(f=>!this.research||showInactive||!(f instanceof TFile)||f.extension!=='md'||!inactive(value(this.note(f.path)?.meta.status))&&!/^(弃用|已废弃|归档|已归档)[｜ _]/.test(f.basename)).map(f=>({f,path:f.path,name:this.label(f.path,f.parent?.path),sortName:this.sharedTitle(f.path)||f.name,realName:f.name,folder:f instanceof TFolder,ctime:f instanceof TFile?f.stat.ctime:this.folderStats.get(f.path)?.ctime,mtime:f instanceof TFile?f.stat.mtime:this.folderStats.get(f.path)?.mtime}));
  const pref=this.preference(scope),order=pref.order?.map(key=>this.entry(scope,key)?.destination||key);
  // Tree hierarchy always retains folders for navigation, even a document-only
  // card filter. Each sibling group uses the very same comparator/preferences.
  return browseItems(items,{...pref,content:'all',order},this.data.profile==='writing'?manuscriptCompare:undefined);
 }
 createTimetable(name:string,source?:string,reviewedMarkdown?:string,example=false){return this.mutate(async()=>{
  const path=createTarget(TIMETABLE_ROOT,name,false);
  if(!this.isAllowed(path))throw Error(tr('课程表目录位于排除范围'));
  let imported:ReturnType<typeof legacyTimetable>;
  if(reviewedMarkdown!==undefined){
   const file=this.managedFile(source||'');
   if(!(file instanceof TFile)||file.extension!=='md'||file.stat.size>1024*1024)throw Error(tr('原课表不可用'));
   const current=await this.app.vault.cachedRead(file);
   if(current!==reviewedMarkdown||file.path!==source)throw Error(tr('原课表已变化，请重新核对'));
   imported=legacyTimetable(current);
   if(!imported)throw Error(tr('原课表表格格式无法安全转换'));
  }
  const parts=TIMETABLE_ROOT.split('/');
  let directory='';
  for(const part of parts){
   directory=directory?directory+'/'+part:part;
   const existing=this.app.vault.getAbstractFileByPath(directory);
   if(existing instanceof TFolder)continue;
   if(existing)throw Error(tr('课程表目录与现有文件冲突'));
   await this.app.vault.createFolder(directory);
  }
  if(this.app.vault.getAllLoadedFiles().some(file=>file.path.toLowerCase()===path.toLowerCase()))throw Error(tr('已存在同名课表'));
  await this.app.vault.create(path,timetableTemplate(source,imported,example,englishUI()));
  this.reindex();
  return path;
 });}
 async createItem(parent:string,name:string,folder:boolean,kind?:'project'|WritingKind){if(folder&&(kind==='long'||kind==='short-collection'))return this.createWritingWork(parent==='/'?'':parent,name,kind);return this.mutate(async()=>{
  const root=parent===''||parent==='/'?this.app.vault.getRoot():this.managedFile(parent);if(!(root instanceof TFolder))throw Error(tr('创建位置不是文件夹'));
  const path=createTarget(root===this.app.vault.getRoot()?'':root.path,name,folder);if(!this.isAllowed(path))throw Error(tr('创建位置位于排除范围'));
  if(this.app.vault.getAllLoadedFiles().some(f=>f.path.toLocaleLowerCase()===path.toLocaleLowerCase()))throw Error(tr('已存在同名文件或目录，不会覆盖'));
  if(folder){await this.app.vault.createFolder(path);if(kind==='project'&&(this.data.profile==='research'||this.data.profile==='education')){this.data.projectFolders.push(path);await this.save();}}else await this.app.vault.create(path,'');this.reindex();return path;
 });}
 private deletionSignature(file:TFile|TFolder){const files=this.app.vault.getAllLoadedFiles().filter(f=>under(f.path,file.path));return {count:Math.max(0,files.length-1),signature:JSON.stringify(files.map(f=>[f.path,f instanceof TFile?[f.stat.ctime,f.stat.mtime,f.stat.size]:null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))))};}
 deletionTicket(path:string):DeleteTicket {const file=this.managedFile(path);return {file,path,...this.deletionSignature(file)};}
 async trashConfirmed(ticket:DeleteTicket){return this.mutate(async()=>{
  const f=this.managedFile(ticket.path);if(f!==ticket.file||f.path!==ticket.path||this.deletionSignature(f).signature!==ticket.signature)throw Error(tr('确认期间目标或目录内容已变化，请重新检查后删除'));
  // Explicit local trash avoids a user's permanent-delete preference. This is
  // never Vault.delete(), OS recursive deletion or an unconfirmed batch action.
  await this.app.vault.trash(f,false);this.reindex();await this.save();return ticket.path;
 });}
 async copyVaultPath(path:string){
  const f=path?this.managedFile(path):this.app.vault.getRoot();
  const adapter=this.app.vault.adapter;
  if(path&&(!await adapter.stat(f.path)||this.app.vault.getAbstractFileByPath(path)!==f||f.path!==path))throw Error(tr('目标已移动、删除或暂不可用'));
  const value=adapter instanceof FileSystemAdapter?(path?adapter.getFullPath(f.path):adapter.getBasePath()):f.path;
  await window.navigator.clipboard.writeText(value);
 }
 hasDesktop():boolean{return !Platform.isMobile&&desktopAvailable(this.app.workspace);}
 async desktopAction(action:DesktopAction,path:string,position:{x:number,y:number},doc:Document){
  if(Platform.isMobile)throw Error(tr('当前平台没有桌面本地文件入口'));
  if(path)this.managedFile(path);
  const result=requestDesktop(this.app.workspace,action,path);
  if(result){await result;return;}
  if(path)await this.nativeFileMenu(path,position,doc);
  else await this.copyVaultPath('');
 }
 async nativeFileMenu(path:string,position:{x:number,y:number},doc:Document){
  const f=this.managedFile(path);
  if(Platform.isMobile)throw Error(tr('当前平台没有桌面本地文件入口'));
  if(!await this.app.vault.adapter.stat(f.path)||this.app.vault.getAbstractFileByPath(path)!==f||f.path!==path)throw Error(tr('目标已移动、删除或暂不可用'));
  const menu=new Menu();
  this.app.workspace.trigger('file-menu',menu,f,'file-explorer');
  menu.showAtPosition(position,doc);
 }
 private assertFree(f:TFile|TFolder,next:string){if(!this.isAllowed(next))throw Error(tr('目标位于工作台排除范围'));if(this.app.vault.getAllLoadedFiles().some(x=>x!==f&&x.path.toLocaleLowerCase()===next.toLocaleLowerCase()))throw Error(tr('目标目录中已存在此名称'));}
 renameReal(path:string,name:string){return this.mutate(async()=>{const f=this.managedFile(path),next=renameTarget(path,name,f instanceof TFile);if(next===path)return path;this.assertFree(f,next);await this.app.fileManager.renameFile(f,next);await this.overviewSync;await this.save();this.reindex();return next;});}
 moveDestination(path:string,destination:string){const f=this.managedFile(path),folder=destination===''||destination==='/'?this.app.vault.getRoot():this.app.vault.getAbstractFileByPath(destination);if(!(folder instanceof TFolder)||folder!==this.app.vault.getRoot()&&!this.isAllowed(folder.path))throw Error(tr('目标文件夹不存在或不可用'));const next=moveTarget(f.path,folder.path,f instanceof TFolder);if(next===f.path)throw Error(tr('已经在此目录中'));this.assertFree(f,next);return next;}
 moveReal(path:string,destination:string){return this.mutate(async()=>{const f=this.managedFile(path),next=this.moveDestination(path,destination);await this.app.fileManager.renameFile(f,next);await this.save();this.reindex();return next;});}
 documentsCollapsedFor(scope:string){const value=Object.prototype.hasOwnProperty.call(this.data.documentGroupsCollapsed,scope)?this.data.documentGroupsCollapsed[scope]:undefined;return typeof value==='boolean'?value:this.data.documentsCollapsed;}
 async setDocumentsCollapsed(collapsed:boolean,scope?:string){
  if(scope===undefined){this.data.documentsCollapsed=collapsed;this.data.documentGroupsCollapsed={};}
  else this.data.documentGroupsCollapsed={...this.data.documentGroupsCollapsed,[scope]:collapsed};
  for(const leaf of this.app.workspace.getLeavesOfType(MAIN))if(leaf.view instanceof WorkbenchView)for(const list of Array.from(leaf.view.contentEl.querySelectorAll<HTMLDetailsElement>('.rw-tree-documents')))if(scope===undefined||list.dataset.documentScope===scope)list.open=!collapsed;
  await this.save();
 }
 clearNativeLocation(){
  this.locateEpoch++;
  this.locatedRow?.removeClass('rw-native-located');
  this.locatedRow=undefined;
 }
 async locateNative(path:string){
  const epoch=++this.locateEpoch,f=this.managedFile(path);let leaf=this.app.workspace.getLeavesOfType('file-explorer')[0];
  if(!leaf){leaf=this.app.workspace.getLeftLeaf(false)!;if(!leaf)throw Error(tr('当前工作区无法显示原生文件树'));await leaf.setViewState({type:'file-explorer',active:true});}
  await leaf.loadIfDeferred();if(epoch!==this.locateEpoch)return false;await this.app.workspace.revealLeaf(leaf);if(epoch!==this.locateEpoch)return false;
  // File Explorer has no public typed reveal API. Isolate this feature-detected
  // adapter; identify native items by their real path, never displayed text.
  const view=leaf.view as typeof leaf.view&{revealInFolder?:(file:TFile|TFolder)=>unknown;fileItems?:Record<string,{el?:HTMLElement;selfEl?:HTMLElement}>};
  if(typeof view.revealInFolder!=='function'){new Notice(tr('已显示原生 Files；此 Obsidian 版本暂不支持自动定位。'));return false;}
  await view.revealInFolder(f);
  for(let attempt=0;attempt<10;attempt++){
   if(epoch!==this.locateEpoch)return false;
   const item=view.fileItems?.[f.path],row=item?.selfEl||item?.el;
   if(row?.isConnected){this.locatedRow?.removeClass('rw-native-located');view.containerEl.querySelectorAll('.rw-native-located').forEach(el=>el.removeClass('rw-native-located'));row.addClass('rw-native-located');this.locatedRow=row;return true;}
   await new Promise(r=>window.setTimeout(r,30));
  }
  new Notice(tr('已展开原生 Files；目标行仍在加载，请重试定位。'));return false;
 }
 isAllowed(path:string){return !!path&&allowed(path,this.data.excludes);}
 save(){const payload=JSON.parse(JSON.stringify(this.data));this.writeQueue=this.writeQueue.catch(()=>{}).then(()=>this.saveData(payload));this.writeQueue.catch(()=>new Notice(tr('工作台收藏/历史保存失败，请检查 Vault 可写状态。')));return this.writeQueue;}
 isDocument(path:string){const f=this.app.vault.getAbstractFileByPath(path);return f instanceof TFile&&cardFile(f.extension)&&this.isAllowed(path);}
 track(path:string){if(!this.isDocument(path))return;this.data.recent=visit(this.data.recent,path);void this.save();}
 async favorite(path:string){if(!this.isAllowed(path))return;this.data.favorites=this.data.favorites.includes(path)?this.data.favorites.filter(p=>p!==path):[...this.data.favorites,path];await this.save();this.renderAll();}
 reindex(){
  if(this.currentFile&&!this.isAllowed(this.currentFile.path)){this.currentFile=null;this.contextPath='';}
  const recent=this.data.recent.filter(v=>this.isDocument(v.path)&&Number.isFinite(v.at));if(recent.length!==this.data.recent.length){this.data.recent=recent;void this.save();}
  const detected=entryRoots(this.app.vault.getRoot().children.filter(x=>x instanceof TFolder).map(x=>x.path));this.roots=this.research?detected.map((p,i)=>{const configured=this.data.researchRoots?.[i];return configured&&this.app.vault.getAbstractFileByPath(configured) instanceof TFolder?configured:p;}):[];if(this.research)this.data.researchRoots=[...this.roots];
  this.notes=this.app.vault.getMarkdownFiles().filter(f=>this.isAllowed(f.path)).map(f=>{const cache=this.app.metadataCache.getFileCache(f);return {path:f.path,name:f.basename,meta:cache?.frontmatter||{},tags:[...new Set(getAllTags(cache||{})||[])].map(t=>t.replace(/^#/,''))};});
  this.notesByPath=new Map(this.notes.map(n=>[n.path,n]));
  this.renderAll();void this.refreshFolderStats();
 }
 syncNavigationSelection(){
  for(const leaf of this.app.workspace.getLeavesOfType(NAV))if(leaf.view instanceof ContextView){
   const buttons=Array.from(leaf.view.contentEl.querySelectorAll<HTMLButtonElement>('[data-nav-key]'));
   const folders=buttons.flatMap(b=>b.dataset.navKey?.startsWith('path:')?[b.dataset.navKey.slice(5)]:[]);
   const current=activeNavigation(this.navigationPage(),folders),selected=buttons.some(b=>b.dataset.navKey===current)?current:'home';
   for(const b of buttons){const active=b.dataset.navKey===selected;b.toggleClass('is-active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
  }
 }
 renderSidebars(){for(const t of [NAV])for(const l of this.app.workspace.getLeavesOfType(t))if(l.view instanceof ContextView)l.view.render();}
 renderAll(){if(this.unloading)return;this.renderSidebars();for(const l of this.app.workspace.getLeavesOfType(MAIN))if(l.view instanceof WorkbenchView)l.view.render();}
 contextFor(path:string){const top=path.split('/')[0];return this.app.vault.getAbstractFileByPath(top) instanceof TFolder?top:'';}
 private actionViews=new WeakSet<MarkdownView>();
 private addNoteActions(){const v=this.app.workspace.getActiveViewOfType(MarkdownView);if(!v||this.actionViews.has(v))return;this.actionViews.add(v);
  const home=v.addAction('panels-top-left',tr('返回工作台（保留浏览位置）'),()=>this.resume());
  this.register(()=>home.remove());
 }
 async resume(){
  const leaf=this.app.workspace.getLeavesOfType(MAIN)[0];
  if(leaf){await this.app.workspace.revealLeaf(leaf);this.app.workspace.setActiveLeaf(leaf,{focus:true});await leaf.loadIfDeferred();}
  else await this.open(this.currentFile?{kind:'path',path:this.currentFile.path}:{kind:'home'});
 }
 async addCard(scope:string,target:string){
  if(scope)return;
  const f=this.app.vault.getAbstractFileByPath(target);
  if(!this.isAllowed(target)||!(f instanceof TFolder || f instanceof TFile&&cardFile(f.extension)))return;
  const hidden=this.data.entries.find(e=>e.scope===scope&&e.target===target&&e.hidden);if(hidden){hidden.hidden=false;await this.save();this.renderAll();return;}
  if(this.entrances(scope).some(c=>c.path===target)||this.data.cards.some(c=>c.scope===scope&&c.target===target)){new Notice(tr('此入口已存在。'));return;}
  this.data.cards.push({scope,target});await this.save();this.renderAll();
 }
 sharedTitle(path:string){return this.data.sharedNames?.find(e=>e.path===path)?.title.trim()||'';}
 entry(scope:string,target:string){return this.data.entries.find(e=>e.scope===scope&&e.target===target);}
 async setEntry(scope:string,target:string,patch:Partial<EntryDisplay>){if(scope===NAV_SCOPE&&patch.destination&&!(this.app.vault.getAbstractFileByPath(patch.destination) instanceof TFolder)){new Notice(tr('常驻导航入口只能关联真实文件夹。'));return;}if(patch.destination){const f=this.app.vault.getAbstractFileByPath(patch.destination);if(!this.isAllowed(patch.destination)||!(f instanceof TFolder||f instanceof TFile&&cardFile(f.extension))){new Notice(tr('关联位置不存在或不可用。'));return;}}const entry=this.entry(scope,target),path=Object.prototype.hasOwnProperty.call(patch,'destination')?(patch.destination||target):(entry?.destination||target);
  if(Object.prototype.hasOwnProperty.call(patch,'title')){const title=patch.title?.trim()||'',shared=this.data.sharedNames.find(e=>e.path===path);if(shared)shared.title=title;else this.data.sharedNames.push({path,title,origin:{scope,target,title:entry?.title||''}});}
  if(entry)Object.assign(entry,patch);else this.data.entries.push({...patch,scope,target});await this.save();this.renderAll();}
 async removeCard(scope:string,target:string){
  this.data.cards=this.data.cards.filter(c=>c.scope!==scope||c.target!==target);
  const automatic=this.children(scope).some(f=>f.path===target&&(f instanceof TFolder&&(scope!==''||homeFolder(f.path,this.research))||f instanceof TFile&&cardFile(f.extension)));
  await this.setEntry(scope,target,{hidden:automatic});
 }
 preference(scope:string):PagePreference{const pref=this.data.views.find(v=>v.scope===scope)||{scope,mode:'cards' as const};return {...pref,sort:pref.sort==='name'?'display-name':pref.sort??'real-name'};}
 async setDisplayOrder(scope:string,key:string,delta:-1|1){const pref=this.preference(scope),items=this.entrances(scope,true);await this.setPreference(scope,{sort:'custom',order:moveDisplayOrder(items,pref.order||[],key,delta,this.data.profile==='writing'?manuscriptCompare:undefined)});}
 async setMode(scope:string,mode:'cards'|'list'){await this.setPreference(scope,{mode});}
 async setPreference(scope:string,patch:Partial<PagePreference>){const next={...this.preference(scope),...patch,scope};this.data.views=this.data.views.filter(v=>v.scope!==scope);this.data.views.push(next);await this.save();this.renderAll();}
 remember(scope:string,target:string){if(this.data.selections.some(s=>s.scope===scope&&s.target===target))return;this.data.selections=this.data.selections.filter(s=>s.scope!==scope);this.data.selections.push({scope,target});void this.save();}
 label(path:string,scope?:string){const f=this.app.vault.getAbstractFileByPath(path);const i=this.roots.indexOf(path);return this.sharedTitle(path)||(i>=0?tr(ENTRIES[i].label):this.research?displayName(this.note(path)?title(this.note(path)!):f instanceof TFile?f.basename:f?.name||path):f instanceof TFile?f.basename:f?.name||path);}
 private createQueue:Promise<unknown>=Promise.resolve();
 createInboxNote():Promise<unknown>{
  const create=async()=>{
   const root=(this.data.newNoteFolder??this.roots[0]??this.app.fileManager.getNewFileParent('').path).replace(/^\/+|\/+$/g,'');if(root&&(!(this.app.vault.getAbstractFileByPath(root) instanceof TFolder)||!this.isAllowed(root))){new Notice(tr('新建文档目录不存在或不可用，请在工作台设置中选择。'));return;}
   for(let i=0;i<10000;i++){
    const path=inboxCandidate(root,i);if(this.app.vault.getAbstractFileByPath(path))continue;
    let f:TFile;
    try{f=await this.app.vault.create(path,'');}
    catch(e){if(this.app.vault.getAbstractFileByPath(path))continue;throw e;}
    await this.openPath(f.path);return f.path;
   }
   throw new Error(tr('临时资料文件名冲突过多'));
  };
  this.createQueue=this.createQueue.catch(()=>{}).then(create);return this.createQueue;
 }
 // Interior pages show actual children; only home accepts manual cards.
 entrances(scope:string,showInactive=true,foldersOnly=false){
  const automatic=this.children(scope).filter(f=>(f instanceof TFolder&&(scope!==''||homeFolder(f.path,this.research)))||(f instanceof TFile&&cardFile(f.extension))).map(f=>f.path);
  const seen=new Set<string>();
  return visibleTargets(scope,automatic,scope?[]:this.data.cards,this.data.entries).flatMap(key=>{
   const local=this.entry(scope,key),target=scope?key:local?.destination||key,f=this.app.vault.getAbstractFileByPath(target);if(!f||foldersOnly&&!(f instanceof TFolder)||!this.isAllowed(target)||seen.has(target))return [];
   const canonical=this.resolveEntry(target,scope),display=this.entry(canonical.scope,canonical.target)||local;
   if(this.research&&!showInactive&&(scope===this.roots[1]&&inactive(projectStatus(target,this.root(target)))||f instanceof TFile&&(inactive(value(this.note(target)?.meta.status))||/^(弃用|已废弃|归档|已归档)[｜ _]/.test(f.basename))))return [];
   seen.add(target);const i=this.roots.indexOf(key),name=this.sharedTitle(target)||(i>=0?tr(ENTRIES[i].label):this.label(target,scope));
   const root=f instanceof TFolder&&this.project(target)?this.root(target):this.note(target);
   return [{key,path:target,f,name,sortName:this.sharedTitle(target)||f.name,realName:f.name,folder:f instanceof TFolder,description:display?.description??(root?value(root.meta.summary):i>=0?tr(ENTRIES[i].hint):''),ctime:f instanceof TFile?f.stat.ctime:this.folderStats.get(target)?.ctime,mtime:f instanceof TFile?f.stat.mtime:this.folderStats.get(target)?.mtime,root}];
  });
 }
 folderStats=new Map<string,{ctime:number;mtime:number}>();private statsEpoch=0;
 async refreshFolderStats(){const epoch=++this.statsEpoch;const rows=await Promise.all(this.app.vault.getAllLoadedFiles().filter(f=>f instanceof TFolder&&this.isAllowed(f.path)).map(async f=>{try{return [f.path,await this.app.vault.adapter.stat(f.path)] as const;}catch{return [f.path,null] as const;}}));if(epoch!==this.statsEpoch)return;this.folderStats=new Map(rows.filter((r):r is readonly [string,{ctime:number;mtime:number;type:'folder'|'file';size:number}]=>!!r[1]).map(([path,stat])=>[path,{ctime:stat.ctime,mtime:stat.mtime}]));this.renderAll();}
 navigationPage():Page {const native=this.app.workspace.getActiveViewOfType(MarkdownView);if(native?.file)return {kind:'path',path:native.file.path};const view=this.app.workspace.getActiveViewOfType(WorkbenchView)||this.app.workspace.getLeavesOfType(MAIN).map(l=>l.view).find(v=>v instanceof WorkbenchView);return view instanceof WorkbenchView?view.page:{kind:'home'};}
 navigationGroups(includeHidden=false){
  const roots=this.children('').filter((file):file is TFolder=>file instanceof TFolder);
  const pins=this.data.navigation.pinned;
  const automatic=roots.filter(file=>homeFolder(file.path,this.research)).map(file=>file.path);
  const otherKeys=[...new Set([...roots.filter(file=>!automatic.includes(file.path)).map(file=>file.path),...this.data.navigation.otherFolders])];
  const row=(key:string)=>{
   const entry=this.entry(NAV_SCOPE,key),path=entry?.destination||key,file=this.app.vault.getAbstractFileByPath(path);
   const valid=file instanceof TFolder&&this.isAllowed(path),i=this.roots.indexOf(key);
   const realName=file?.name||key.split('/').pop()||key;
   const name=this.sharedTitle(path)||(i>=0?tr(ENTRIES[i].label):this.research?displayName(realName):realName);
   const dates=this.folderStats.get(path);
   return {key,path,name,sortName:name,realName,folder:true,pinned:pins.includes(key),valid,description:entry?.description??(i>=0?tr(ENTRIES[i].hint):''),hidden:entry?.hidden,ctime:dates?.ctime,mtime:dates?.mtime};
  };
  const show=(entry:ReturnType<typeof row>)=>includeHidden||entry.valid&&!entry.hidden;
  const main=automatic.filter(key=>!pins.includes(key)).map(row).filter(show);
  const other=otherKeys.map(row).filter(entry=>includeHidden||entry.valid&&!this.data.navigation.hiddenOther.includes(entry.key));
  return {workbench:navigationItems(main,this.data.navigation.orders.workbench,this.preference('')),pinned:navigationItems(pins.map(row).filter(show),this.data.navigation.orders.pinned,this.preference('')),other:navigationItems(other,this.data.navigation.orders.other,this.preference(''))};
 }
 navigation(el:HTMLElement,go:(page:Page)=>unknown){
  const {workbench:entries,pinned,other:extras}=this.navigationGroups();
  const current=activeNavigation(this.navigationPage(),[...entries.map(e=>e.path),...pinned.map(e=>e.path),...extras.map(e=>e.path)]),selected=current==='home'||current.startsWith('path:')||QUICK_ITEMS.some(q=>q.kind!=='search'&&q.kind===current&&(q.kind!=='domains'||this.research)&&!this.data.navigation.hiddenQuick.includes(q.kind))?current:'home';
  const mark=(b:HTMLButtonElement,key:string)=>{b.dataset.navKey=key;b.toggleClass('is-active',key===selected);if(key===selected)b.setAttribute('aria-current','page');return b;};
  const icon=(b:HTMLButtonElement,name:string)=>{const text=b.textContent||'';b.empty();const span=b.createEl('span',{cls:'rw-nav-icon',attr:{'aria-hidden':'true'}});setIcon(span,name);b.createEl('span',{text,cls:'rw-nav-label'});};
  applyTheme(el,this.data.theme);const tools=el.createDiv('rw-nav-toolbar');
  const home=button(tools,'',()=>go({kind:'home'}),'rw-nav-tool rw-home-tool');icon(home,'house');mark(home,'home');home.title=this.data.workbenchName;home.setAttribute('aria-label',tr('工作台首页'));
  for(const [label,name,run] of [['导航设置','settings',()=>new NavigationSettings(this.app,this).open()],...(!Platform.isMobile?[['应用工作台布局','panels-top-left',()=>this.desktopLayout()] as const]:[]),['使用说明','circle-help',()=>new HelpModal(this.app,this).open()]] as const){const b=button(tools,'',run,'rw-nav-tool');setIcon(b,name);b.title=tr(label);b.setAttribute('aria-label',tr(label));}
  const editGroup=(heading:HTMLElement)=>heading.addEventListener('contextmenu',e=>{e.preventDefault();const m=workbenchMenu();m.addItem(i=>i.setTitle(tr('导航设置')).setIcon('settings').onClick(()=>new NavigationSettings(this.app,this).open()));m.showAtPosition({x:e.clientX,y:e.clientY});});
  const editEntry=(b:HTMLElement,key:string)=>b.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();new EntryEditor(this.app,this,NAV_SCOPE,key).open();});
  editGroup(el.createEl('h3',{text:tr('工作台'),cls:'rw-nav-group'}));
  const entrance=(entry:typeof entries[number])=>{const b=mark(button(el,entry.name,()=>go({kind:'path',path:entry.path}),'rw-nav-link'),'path:'+entry.path);icon(b,entry.pinned?'folder-symlink':'folder');b.dataset.entryKind=entry.pinned?'custom':'default';b.dataset.entryKey=entry.key;b.dataset.path=entry.path;b.title=[entry.description,entry.path].filter(Boolean).join('\n');b.dataset.description=entry.description;editEntry(b,entry.key);};
  entries.forEach(entrance);pinned.forEach(entrance);
  if(extras.length){editGroup(el.createEl('h3',{text:tr('其他目录'),cls:'rw-nav-group'}));for(const f of extras){const b=mark(button(el,f.name,()=>go({kind:'path',path:f.path}),'rw-nav-link'),'path:'+f.path);icon(b,'folder');b.dataset.path=f.path;b.title=[f.description,f.path].filter(Boolean).join('\n');editEntry(b,f.key);}}
  el.createEl('h3',{text:tr('快速访问'),cls:'rw-nav-group'});
  for(const item of QUICK_ITEMS)if(item.kind!=='search'&&(item.kind!=='domains'||this.research)&&!this.data.navigation.hiddenQuick.includes(item.kind))icon(mark(button(el,tr(item.label),()=>this.openQuick(item.kind),'rw-nav-link'),item.kind),item.icon);
  el.createEl('h3',{text:tr('工具'),cls:'rw-nav-group'});
  for(const kind of this.data.tools){const item=TOOL_ITEMS.find(t=>t.kind===kind)!;icon(button(el,tr(item.label),()=>this.openTool(kind),'rw-nav-link'),item.icon);}
  icon(button(el,tr('插件设置'),()=>this.openPluginSettings(),'rw-nav-link'),'sliders-horizontal');
 }
 children(path:string){const folder=path?this.app.vault.getAbstractFileByPath(path):this.app.vault.getRoot();return folder instanceof TFolder?folder.children.filter(x=>this.isAllowed(x.path)).sort((a,b)=>Number(b instanceof TFolder)-Number(a instanceof TFolder)||compare(a,b)):[];}
 note(path:string){return this.notesByPath.get(path);}
 async manuscriptCount(file:TFile,raw?:string){const saved=this.manuscriptCounts.get(file.path);if(raw===undefined&&saved&&saved.mtime===file.stat.mtime&&saved.size===file.stat.size)return saved.count;const count=manuscriptWords(raw??await this.app.vault.cachedRead(file));this.manuscriptCounts.set(file.path,{mtime:file.stat.mtime,size:file.stat.size,count});return count;}
 isManuscriptChapter(path:string){if(this.data.profile!=='writing')return false;let parent=this.app.vault.getAbstractFileByPath(path)?.parent;while(parent&&parent!==this.app.vault.getRoot()){if(this.isWritingWork(parent.path)){const structure=this.workStructure(parent.path);return [...structure.chapters,...structure.volumes.flatMap(v=>v.chapters)].some(i=>i.path===path);}parent=parent.parent;}return false;}
 writingRoot(path:string){const linked=this.data.writingOverviewLinks[path];if(linked&&this.isAllowed(linked)&&this.app.vault.getAbstractFileByPath(linked) instanceof TFile){const note=this.note(linked);if(note)return note;}const direct=(n:Note)=>this.app.vault.getAbstractFileByPath(n.path)?.parent?.path===path;const marked=this.notes.find(n=>labeledWritingRoot(n)&&direct(n));if(marked)return marked;if(this.data.writingWorks.includes(path)||this.children(path).some(f=>f instanceof TFolder&&volumeName(f.name)))return rootCandidates(path,this.notes).find(direct);}
 isWritingWork(path:string){if(this.data.profile!=='writing'||!path)return false;return this.data.writingWorks.includes(path)||!!this.writingRoot(path)||this.children(path).some(f=>f instanceof TFolder&&volumeName(f.name));}
 async selectWritingWork(path:string){if(this.data.writingWorks.includes(path))this.data.writingWorks=this.data.writingWorks.filter(p=>p!==path);else this.data.writingWorks.push(path);await this.save();this.renderAll();}
 async setWritingRole(path:string,role?:WritingRole){if(role)this.data.writingRoles[path]=role;else delete this.data.writingRoles[path];await this.save();this.renderAll();}
 workStructure(path:string){const overview=this.writingRoot(path)?.path;return writingStructure(path,p=>this.writingItems(p).filter(i=>i.path!==overview),{...this.data.writingRoles,...Object.fromEntries(Object.keys(this.data.ideaLinks).map(p=>[p,'related' as const]))});}
 writingWorks(){return this.app.vault.getAllLoadedFiles().filter((f):f is TFolder=>f instanceof TFolder&&f!==this.app.vault.getRoot()&&this.isAllowed(f.path)&&this.isWritingWork(f.path)).map(f=>({path:f.path,name:this.label(f.path),modified:this.overviewDates(f.path,this.writingRoot(f.path)).mtime||this.folderStats.get(f.path)?.ctime||0})).sort((a,b)=>b.modified-a.modified||compare(a,b));}
 manuscriptSequence(path:string){let parent=this.app.vault.getAbstractFileByPath(path)?.parent;while(parent&&parent!==this.app.vault.getRoot()){if(this.isWritingWork(parent.path)){const structure=this.workStructure(parent.path);return [...structure.chapters,...structure.volumes.flatMap(v=>v.chapters)].map(i=>i.path);}parent=parent.parent;}return [];}
 writingItems(path:string):WritingItem[]{return this.browseChildren(path).map(({f})=>({path:f.path,name:f instanceof TFile?f.basename:f.name,folder:f instanceof TFolder,meta:this.note(f.path)?.meta}));}
 project(path:string){
  if(this.data.profile==='writing')return this.isWritingWork(path);
  if(this.data.profile!=='research'&&this.data.profile!=='education')return false;const folder=this.app.vault.getAbstractFileByPath(path);if(!(folder instanceof TFolder)||!this.isAllowed(path)||this.data.projectHidden.includes(path))return false;
  return this.data.projectFolders.includes(path)||!!this.root(path);
 }
 root(path:string){
  if(this.data.profile==='writing')return this.writingRoot(path);
  const linked=this.data.projectOverviewLinks[path];if(linked&&this.isAllowed(linked)&&this.app.vault.getAbstractFileByPath(linked) instanceof TFile){const note=this.note(linked);if(note)return note;}
  const candidates=rootCandidates(path,this.notes),direct=candidates.find(n=>this.app.vault.getAbstractFileByPath(n.path)?.parent?.path===path);const legacyOwner=projectPath(path,this.roots);if(direct){const ownFoundation=legacyOwner&&legacyOwner!==path&&/^01[ _｜-]*(?:Foundation|基础)/i.test(path.split('/').pop()||'');if(!ownFoundation||this.data.projectFolders.includes(path))return direct;}
  // Preserve old Research project roots located in their foundation subfolder.
  if(projectPath(path,this.roots)===path)return candidates.find(n=>{const parent=this.app.vault.getAbstractFileByPath(n.path)?.parent;return parent&&parent.path!==path&&(!this.data.projectFolders.includes(parent.path))&&/^01[ _｜-]*(?:Foundation|基础)/i.test(parent.name);});
 }
 async markProject(path:string,enabled:boolean){const folder=this.managedFile(path);if(!(folder instanceof TFolder))return;this.data.projectFolders=this.data.projectFolders.filter(p=>p!==path);this.data.projectHidden=this.data.projectHidden.filter(p=>p!==path);(enabled?this.data.projectFolders:this.data.projectHidden).push(path);await this.save();this.renderAll();}
 async associateProject(path:string,filePath:string){const folder=this.managedFile(path),file=this.app.vault.getAbstractFileByPath(filePath);if(!(folder instanceof TFolder)||!(file instanceof TFile)||file.extension!=='md'||!this.isAllowed(file.path))return;if(this.data.profile==='writing'){this.data.writingOverviewLinks[path]=file.path;if(!this.data.writingWorks.includes(path))this.data.writingWorks.push(path);await this.save();this.renderAll();}else{this.data.projectOverviewLinks[path]=file.path;await this.markProject(path,true);}if(typeof this.app.fileManager.processFrontMatter==='function')try{await this.syncOverviewName(path,file.path);}catch(e){new Notice(uiError(e));}}
 chooseProjectOverview(path:string){new MarkdownSourcePicker(this.app,this,file=>void this.associateProject(path,file),'选择已有项目概览').open();}
 private openQueue:Promise<unknown>=Promise.resolve();
 open(page?:Page){const run=async()=>{
  let leaf=this.app.workspace.getLeavesOfType(MAIN)[0];const fresh=!leaf;
  this.openingWorkbench=fresh;
  try{
   if(!leaf){leaf=this.app.workspace.getLeaf('tab');await leaf.setViewState({type:MAIN,active:true});}
   leaf.setPinned(true);await this.app.workspace.revealLeaf(leaf);this.app.workspace.setActiveLeaf(leaf,{focus:true});await leaf.loadIfDeferred();if(page&&leaf.view instanceof WorkbenchView)leaf.view.go(page);
  }finally{this.openingWorkbench=false;}
  if(fresh&&leaf.view instanceof WorkbenchView)leaf.view.finishStartup();
 };const next=this.openQueue.catch(()=>{}).then(run);this.openQueue=next;return next;}
 async openPath(path:string,newTab=false){
  if(!this.isAllowed(path)){new Notice(tr('此路径不在工作台可见范围内。'));return;}
  const f=this.app.vault.getAbstractFileByPath(path);if(!f){new Notice(tr('文件或目录已不存在。'));this.reindex();return;}
  if(f instanceof TFolder){await this.open({kind:'path',path});return;}
  if(f instanceof TFile){
   let target:WorkspaceLeaf|undefined;
   // Never switch an unrelated reading pane to source mode: Obsidian may autosave
   // that pane and normalize its BOM/line endings before replacing its file.
   if(!newTab)this.app.workspace.iterateRootLeaves(l=>{if(!target&&l.view instanceof MarkdownView&&l.view.file===f&&l.view.getMode()==='source')target=l;});
   target ||= this.app.workspace.getLeaf('tab');await target.openFile(f,{active:true,...(f.extension==='md'?{state:{mode:'source'}}:{})});await this.app.workspace.revealLeaf(target);this.app.workspace.setActiveLeaf(target,{focus:true});
   if(f.extension==='md'){this.currentFile=f;this.contextPath=this.contextFor(f.path);this.track(f.path);this.renderSidebars();}
   if(Platform.isMobile){this.app.workspace.leftSplit?.collapse();this.app.workspace.rightSplit?.collapse();}
  }
 }
 async desktopLayout(){
  if(Platform.isMobile){await this.open({kind:'home'});return;}
  try{
   const before=this.app.workspace.getLayout(),layout=arrangeWorkbenchLayout(before,this.data.layout.preset,()=>crypto.randomUUID());
   // Persist the recovery point before asking Obsidian to apply a layout.
   (this.data as any).workspaceLayoutBackup=JSON.parse(JSON.stringify(before));await this.save();
   await this.app.workspace.changeLayout(layout);this.renderSidebars();
  }catch(e){new Notice(uiError(e));}
 }
 private navigationSetup?:Promise<void>;
 initializeNavigation(fresh=false):Promise<void>{
  if(this.navigationSetup)return this.navigationSetup;
  const prepare=async()=>{
   if(this.unloading)return;
   if(Platform.isMobile){await this.restoreMobileLanding();return;}
   if((this.data as any).navigationInitialized===true)return;
   // Layout is meaningful only after the host has restored all deferred leaves.
   if(!this.layoutReady||typeof this.app.workspace.getLayout!=='function'||typeof this.app.workspace.changeLayout!=='function')return;
   if(!this.app.workspace.getLeavesOfType(NAV).length){await this.desktopLayout();if(!this.app.workspace.getLeavesOfType(NAV).length)return;}
   (this.data as any).navigationInitialized=true;await this.save();
   if((fresh||this.data.startup==='home')&&!this.app.workspace.getLeavesOfType(MAIN).length)await this.open({kind:'home'});
  };
  const next=prepare().finally(()=>{if(this.navigationSetup===next)this.navigationSetup=undefined;});this.navigationSetup=next;return next;
 }
 // The host may discard a custom mobile leaf during plugin reload. Recreate
 // a missing leaf only after layout readiness, in the same queue as explicit opens.
 private restoreMobileLanding(){
  const run=async()=>{
   const workspace=this.app.workspace;
   if(!this.layoutReady||this.unloading||workspace.getLeavesOfType(MAIN).length)return;
   const active=workspace.activeLeaf,keepActive=active&&active.getViewState().type!=='empty';
   const leaf=workspace.getLeaf('tab');
   const state=this.data.startup==='restore'?this.data.mobileWorkbenchState:undefined;
   try{await leaf.setViewState({type:MAIN,active:!keepActive,state:state&&typeof state==='object'?state as Record<string,unknown>:undefined});leaf.setPinned(true);await leaf.loadIfDeferred();
    if(!keepActive){await workspace.revealLeaf(leaf);workspace.setActiveLeaf(leaf,{focus:false});}
    if(leaf.view instanceof WorkbenchView)leaf.view.finishStartup();
   }finally{if(keepActive&&workspace.activeLeaf!==active)workspace.setActiveLeaf(active,{focus:false});}
  };
  const next=this.openQueue.catch(()=>{}).then(run);this.openQueue=next;return next;
 }
 rememberMobileState(view:WorkbenchView){if(!Platform.isMobile)return;this.data.mobileWorkbenchState=JSON.parse(JSON.stringify(view.getState()));void this.save();}
 async restoreDesktopLayout(){const backup=(this.data as any).workspaceLayoutBackup;if(!backup||Platform.isMobile)return;try{await this.app.workspace.changeLayout(migrateLegacyViewTypes(backup));delete (this.data as any).workspaceLayoutBackup;await this.save();this.renderSidebars();}catch(e){new Notice(uiError(e));}}

}

class WorkbenchView extends ItemView {
 page:Page={kind:'home'};history:Page[]=[]; future:Page[]=[];private body!:HTMLElement;private searchInput!:HTMLInputElement;
 private showInactive=false;private sort='name';private searchTimer:number|undefined;
 private scrolls:Record<string,number>={};private lastPreviewPath='';private renderedFolder='';private renderedWorkspace='';
 private expanded=new Set<string>();private collapsedBranches=new Set<string>();private previewComponent?:Component;private previewEpoch=0;
 private closed=false;private initialRestore=true;private startupPending=false;private landingReady=false;private welcome:WelcomeToast;private greetingTimer:number|undefined;
 private mobileViewportCleanup?:(restore?:boolean)=>void;private mobileTreeOverlay?:HTMLElement;private mobileTreeShield?:HTMLElement;private mobileTreeShieldTimer?:number;private mobileTreeTrigger?:HTMLButtonElement;private cancelDrag?:()=>void;private cancelResize?:()=>void;private descriptionObserver?:ResizeObserver;private directionObserver?:ResizeObserver;private cardLayoutObserver?:ResizeObserver;
 private treePagers:{el:HTMLElement;first:()=>void;last:()=>void;locate:(path:string)=>boolean}[]=[];private pageOffsets:Record<string,number>={};
 constructor(leaf:WorkspaceLeaf,public plugin:ResearchWorkbench){super(leaf);this.welcome=new WelcomeToast(window,plugin.welcomeSession);}
 getViewType(){return MAIN;}getDisplayText(){return this.plugin.data.workbenchName;}getIcon(){return 'panels-top-left';}
 async onOpen(){this.closed=false;this.leaf.setPinned(true);this.render();}async onClose(){if(!this.initialRestore)this.plugin.rememberMobileState(this);this.cardLayoutObserver?.disconnect();this.clearMobileViewport(true);this.closed=true;this.directionObserver?.disconnect();this.clearCardDescriptions();this.clearGreeting();this.clearWelcome();this.cancelResize?.();this.cancelDrag?.();window.clearTimeout(this.searchTimer);this.clearPreview();}getState(){this.captureScroll();return {scrolls:this.scrolls,page:this.page,history:this.history.slice(-80),future:this.future.slice(-80),expanded:[...this.expanded],collapsedBranches:[...this.collapsedBranches],pageOffsets:this.pageOffsets,showInactive:this.showInactive,sort:this.sort};}
 async setState(state:any,result:any){
  this.scrolls=Object.fromEntries(Object.entries(state?.scrolls||{}).filter(([k,v])=>typeof k==='string'&&typeof v==='number'&&Number.isFinite(v)&&v>=0)) as Record<string,number>;
  const valid=(p:any)=>p&&['home','path','recent','favorites','domains','tags','search','other','quick','tools'].includes(p.kind)&&(p.path===undefined||typeof p.path==='string')&&(p.workspace===undefined||typeof p.workspace==='string')&&(p.query===undefined||typeof p.query==='string')&&(p.field===undefined||['tags','domain'].includes(p.field));
  if(valid(state?.page))this.page=state.page;this.history=Array.isArray(state?.history)?state.history.filter(valid).slice(-80):[];this.future=Array.isArray(state?.future)?state.future.filter(valid).slice(-80):[];
  this.pageOffsets=Object.fromEntries(Object.entries(state?.pageOffsets||{}).filter(([,v])=>typeof v==='number'&&Number.isInteger(v)&&v>=0)) as Record<string,number>;
  this.collapsedBranches=new Set(Array.isArray(state?.collapsedBranches)?state.collapsedBranches.filter((p:unknown)=>typeof p==='string'):[]);
  this.expanded=new Set(Array.isArray(state?.expanded)?state.expanded.filter((x:unknown)=>typeof x==='string'):[]);this.showInactive=!!state?.showInactive;this.sort=state?.sort==='updated'?'updated':'name';
  if(this.initialRestore){this.initialRestore=false;this.landingReady=true;this.startupPending=true;if(this.plugin.data.startup==='home'){this.page={kind:'home'};this.history=[];this.future=[];}this.validateStartup();}
  this.leaf.setPinned(true);this.render();this.showStartupWelcome();await super.setState(state,result);
 }
 validateStartup(){
  if(!this.startupPending||!this.plugin.layoutReady)return;this.startupPending=false;
  if(this.page.kind==='path'&&(!this.page.path||!this.plugin.isAllowed(this.page.path)||!this.app.vault.getAbstractFileByPath(this.page.path))){this.page={kind:'home'};this.history=[];this.future=[];}
  this.showStartupWelcome();
 }
 finishStartup(){this.landingReady=true;this.startupPending=!this.plugin.layoutReady;this.showStartupWelcome();}
 clearWelcome(){this.welcome.clear();}
 clearGreeting(){if(this.greetingTimer!==undefined)window.clearInterval(this.greetingTimer);this.greetingTimer=undefined;}
 private showStartupWelcome(){if(this.landingReady&&!this.startupPending&&this.plugin.layoutReady&&!this.plugin.openingWorkbench)this.welcome.land(this.contentEl,this.page.kind==='home',this.plugin.data.welcome);}
 remap(old:string,next:string){
  this.captureScroll();
  const context=this.page.kind==='path'?(this.page.workspace||this.page.path):undefined;
  for(const p of [this.page,...this.history,...this.future]){if(p.path)p.path=remapPath(p.path,old,next);if(p.workspace)p.workspace=remapPath(p.workspace,old,next);}
  this.page=this.prepare(this.page);if(context&&this.plugin.contextPath===remapPath(context,old,next))this.plugin.contextPath=this.page.workspace||this.page.path||'';
  if(this.selectedTreePath)this.selectedTreePath=remapPath(this.selectedTreePath,old,next);
  this.expanded=new Set([...this.expanded].map(p=>remapPath(p,old,next)));this.collapsedBranches=new Set([...this.collapsedBranches].map(p=>remapPath(p,old,next)));this.pageOffsets=Object.fromEntries(Object.entries(this.pageOffsets).map(([p,v])=>[remapPath(p,old,next),v]));
  const key=(k:string)=>k.split(':').map(part=>remapPath(part,old,next)).join(':');
  this.scrolls=Object.fromEntries(Object.entries(this.scrolls).map(([k,v])=>[key(k),v]));
  for(const el of Array.from(this.contentEl.querySelectorAll<HTMLElement>('[data-scroll-key]')))el.dataset.scrollKey=key(el.dataset.scrollKey!);
 }
 removePath(path:string){
  this.expanded=new Set([...this.expanded].filter(p=>!under(p,path)));this.collapsedBranches=new Set([...this.collapsedBranches].filter(p=>!under(p,path)));this.pageOffsets=Object.fromEntries(Object.entries(this.pageOffsets).filter(([p])=>!under(p,path)));
  const contains=(key:string)=>key.split(':').some(part=>under(part,path));
  this.scrolls=Object.fromEntries(Object.entries(this.scrolls).filter(([k])=>!contains(k)));
  for(const el of Array.from(this.contentEl.querySelectorAll<HTMLElement>('[data-scroll-key]')))if(contains(el.dataset.scrollKey!))delete el.dataset.scrollKey;
  if(this.page.path&&under(this.page.path,path)){let parent=path.includes('/')?path.slice(0,path.lastIndexOf('/')):'';while(parent&&!this.app.vault.getAbstractFileByPath(parent))parent=parent.includes('/')?parent.slice(0,parent.lastIndexOf('/')):'';this.page=parent?this.prepare({kind:'path',path:parent}):{kind:'home'};}
  this.clearPreview();this.history=this.history.filter(p=>!p.path||!under(p.path,path));this.future=this.future.filter(p=>!p.path||!under(p.path,path));
 }
 captureScroll(){for(const e of Array.from(this.contentEl.querySelectorAll<HTMLElement>('[data-scroll-key]')))this.recordScroll(e);}
 recordScroll(el:HTMLElement){const key=el.dataset.scrollKey;if(!key||el.dataset.scrollPending==='true')return;
  // Chromium clamps display:none scrollers to zero. That is not a user scroll;
  // keep the tree's last visible offset through drawer close and layout saves.
  if(el.classList.contains('rw-tree')&&el.closest('.rw-tree-collapsed'))return;
  // Obsidian unloads plugin CSS before saving view state on reload. The now
  // unbounded preview reports zero, which is not a user scroll to the top.
  if(el.classList.contains('rw-preview-scroll')&&el.scrollHeight<=el.clientHeight&&(this.scrolls[key]||0)>0)return;
  this.scrolls[key]=el.scrollTop;
 }
 scrollable(el:HTMLElement,key:string){el.dataset.scrollKey=key;if(!el.dataset.scrollBound){el.dataset.scrollBound='true';el.addEventListener('scroll',()=>{this.recordScroll(el);this.app.workspace.requestSaveLayout();});}el.scrollTop=this.scrolls[key]||0;}
 activeNotes(folder:string){if(this.plugin.preference(folder).content==='folders')return [];return this.plugin.browseChildren(folder,this.showInactive).flatMap(item=>{const note=this.plugin.note(item.path);return item.f instanceof TFile&&item.f.extension==='md'&&note?[{...note,name:item.name,folder:false,realName:item.realName,sortName:item.sortName,ctime:item.ctime,mtime:item.mtime}]:[];});}

 workspaceFor(path:string){
  const f=this.app.vault.getAbstractFileByPath(path);
  return this.plugin.contextFor(path)||(f instanceof TFile?f.parent?.path:f===this.app.vault.getRoot()?f.path:undefined);
 }
 private autoPreviewFolder(folder:TFolder){return folder!==this.app.vault.getRoot()&&!this.plugin.project(folder.path)&&this.plugin.preference(folder.path).content!=='folders'&&!this.plugin.children(folder.path).some(x=>x instanceof TFolder);}
 prepare(page:Page):Page {
  if(page.kind!=='path'||!page.path)return {...page};
  let path=page.path;const f=this.app.vault.getAbstractFileByPath(path);
  if(!Platform.isMobile&&!this.plugin.data.layout.treeCollapsed&&f instanceof TFolder&&this.autoPreviewFolder(f)){
   const documents=this.plugin.browseChildren(path,this.showInactive).filter(item=>!item.folder&&this.plugin.isDocument(item.path));const remembered=this.plugin.data.selections.find(item=>item.scope===path)?.target;path=documents.find(item=>item.path===remembered)?.path||documents[0]?.path||path;
  }
  const workspace=this.workspaceFor(path);
  return {...page,path,workspace};
 }
 go(page:Page){
  this.clearWelcome();this.initialRestore=false;this.startupPending=false;
  this.captureScroll();const next=this.prepare(page);
  if(JSON.stringify(next)!==JSON.stringify(this.page)){this.history.push({...this.page});this.future=[];}
  if(this.page.path!==next.path)this.plugin.clearNativeLocation();
  this.page=next;
  if(next.kind==='path'&&next.path&&next.workspace){const target=this.app.vault.getAbstractFileByPath(next.path);let parent=target instanceof TFolder?target.path:target?.parent?.path||'';while(under(parent,next.workspace)&&parent!==next.workspace){this.expanded.add(parent);this.collapsedBranches.delete(parent);parent=parent.slice(0,parent.lastIndexOf('/'));}}
  if(next.kind==='path'&&next.path)this.plugin.contextPath=next.workspace||next.path;this.plugin.renderSidebars();
  this.app.workspace.requestSaveLayout();
  const shell=this.body?.querySelector<HTMLElement>('.rw-directory');
  if(!Platform.isMobile&&next.kind==='path'&&next.workspace&&shell?.dataset.workspace===next.workspace){this.updateWorkspace();this.refreshBack();}else this.render();
  this.plugin.rememberMobileState(this);
 }
 back(){this.clearWelcome();this.captureScroll();const p=this.history.pop();if(p){const top=this.contentEl.scrollTop,continuous=this.page.kind==='path'&&p.kind==='path'&&this.page.workspace===p.workspace;this.future.push({...this.page});if(this.page.path!==p.path)this.plugin.clearNativeLocation();this.page=p;this.app.workspace.requestSaveLayout();this.render();if(continuous)this.contentEl.scrollTop=top;this.plugin.rememberMobileState(this);}}
 forward(){this.clearWelcome();this.captureScroll();const p=this.future.pop();if(p){const top=this.contentEl.scrollTop,continuous=this.page.kind==='path'&&p.kind==='path'&&this.page.workspace===p.workspace;this.history.push({...this.page});if(this.page.path!==p.path)this.plugin.clearNativeLocation();this.page=p;this.app.workspace.requestSaveLayout();this.render();if(continuous)this.contentEl.scrollTop=top;this.plugin.rememberMobileState(this);}}
 refreshBack(){for(const back of Array.from(this.contentEl.querySelectorAll<HTMLButtonElement>('.rw-back')))back.disabled=!this.history.length;const forward=this.contentEl.querySelector<HTMLButtonElement>('.rw-forward');if(forward)forward.disabled=!this.future.length;}
 clearMobileViewport(restore=false){this.closeMobileTree(false);this.clearMobileTreeShield();this.mobileViewportCleanup?.(restore);this.mobileViewportCleanup=undefined;}
 render(){
  if(this.closed)return;this.clearMobileViewport();this.directionObserver?.disconnect();this.clearCardLayout();this.clearCardDescriptions();this.clearGreeting();this.cancelResize?.();this.cancelDrag?.();
  window.clearTimeout(this.searchTimer);
  this.captureScroll();const el=this.contentEl;el.empty();el.addClass('rw-root');applyTheme(el,this.plugin.data.theme);el.toggleClass('rw-mobile',Platform.isMobile);el.dataset.cardSize=this.plugin.data.cardSize;
  if(Platform.isMobile){this.renderMobile(el);return;}
  const bar=el.createDiv('rw-toolbar');
  const back=iconButton(bar,tr('返回上一页'),'chevron-left',()=>this.back(),'rw-button rw-back');back.disabled=!this.history.length;back.setAttribute('aria-label',tr('返回上一页'));
  const forward=iconButton(bar,tr('前进一页'),'chevron-right',()=>this.forward(),'rw-button rw-forward');forward.disabled=!this.future.length;forward.setAttribute('aria-label',tr('前进一页'));
  const home=button(bar,tr('首页'),()=>this.go({kind:'home'}),'rw-home');home.setAttribute('aria-label',tr('返回首页'));
  this.searchInput=bar.createEl('input',{type:'search',placeholder:tr('搜索名称、摘要、标签、项目…'),attr:{'aria-label':tr('搜索工作台')}});
  this.searchInput.value=this.page.kind==='search'?this.page.query||'':'';
  this.searchInput.placeholder=tr('搜索工作台：名称、目录、标签…');
  const search=()=>this.plugin.openQuick('search','',this.searchInput.value);
  this.searchInput.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();search();}});
  const openSearch=button(bar,'',search,'rw-workbench-search');setIcon(openSearch,'search');openSearch.setAttribute('aria-label',tr('搜索工作台'));openSearch.title=tr('按名称、目录和已有元数据查找，在工作台预览');
  const locate=button(bar,tr('Obsidian 搜索'),()=>this.plugin.openNativeSearch(this.searchInput.value),'rw-native-search');locate.setAttribute('aria-label',tr('打开原生搜索'));locate.title=tr('在当前 Vault 原生 Search 中检索');
  const create=(folder:boolean)=>new CreateItemModal(this.app,this.plugin,this.creationFolder(),folder).open();
  button(bar,tr('新建文档'),()=>create(false),'rw-new-note');
  button(bar,tr('新建文件夹'),()=>create(true),'rw-new-folder');
  const createMenu=iconButton(bar,tr('新建'),'plus',()=>{
   const menu=workbenchMenu();
   menu.addItem(item=>item.setTitle(tr('新建文档')).setIcon('file-plus').onClick(()=>create(false)));
   menu.addItem(item=>item.setTitle(tr('新建文件夹')).setIcon('folder-plus').onClick(()=>create(true)));
   const rect=createMenu.getBoundingClientRect();
   menu.showAtPosition({x:rect.left,y:rect.bottom});
  },'rw-new-menu');
  createMenu.setAttribute('aria-haspopup','menu');
  this.body=el.createDiv('rw-body');this.renderBody();
 }
 private clearMobileTreeShield(){if(this.mobileTreeShieldTimer!==undefined)window.clearTimeout(this.mobileTreeShieldTimer);this.mobileTreeShield?.remove();this.mobileTreeShield=undefined;this.mobileTreeShieldTimer=undefined;}
 private closeMobileTree(restoreFocus=true,shield=false){
  if(!this.mobileTreeOverlay)return;
  const tree=this.mobileTreeOverlay.querySelector<HTMLElement>('.rw-tree');if(tree)this.recordScroll(tree);
  const overlay=this.mobileTreeOverlay;this.mobileTreeOverlay=undefined;
  if(shield){overlay.empty();overlay.addClass('rw-mobile-tree-shield');overlay.setAttribute('aria-hidden','true');this.mobileTreeShield=overlay;this.mobileTreeShieldTimer=window.setTimeout(()=>this.clearMobileTreeShield(),280);}else overlay.remove();
  this.treePagers=this.treePagers.filter(p=>p.el.isConnected);
  const trigger=this.mobileTreeTrigger;this.mobileTreeTrigger=undefined;if(trigger){trigger.setAttribute('aria-expanded','false');if(restoreFocus&&trigger.isConnected)trigger.focus({preventScroll:true});}
 }
 private mobileTreeButton(row:HTMLElement,folder:TFolder){
  if(folder===this.app.vault.getRoot())return;
  const trigger=iconButton(row,tr('目录导航'),'list-tree',()=>{if(this.mobileTreeOverlay)this.closeMobileTree();else this.openMobileTree(trigger,folder);},'rw-mobile-tree-toggle');
  trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-haspopup','dialog');
 }
 private openMobileTree(trigger:HTMLButtonElement,folder:TFolder){
  this.closeMobileTree(false);this.clearMobileTreeShield();this.mobileTreeTrigger=trigger;trigger.setAttribute('aria-expanded','true');
  const base=this.app.vault.getAbstractFileByPath(this.page.workspace||folder.path);if(!(base instanceof TFolder)){trigger.setAttribute('aria-expanded','false');this.mobileTreeTrigger=undefined;return;}
  const overlay=this.contentEl.createDiv('rw-mobile-tree-overlay');this.mobileTreeOverlay=overlay;
  const drawer=overlay.createDiv('rw-mobile-directory-drawer');drawer.setAttribute('role','dialog');drawer.setAttribute('aria-modal','true');drawer.setAttribute('aria-label',tr('目录导航'));drawer.tabIndex=-1;
  const heading=drawer.createDiv('rw-mobile-drawer-heading');heading.createEl('h3',{text:tr('目录与文档')});
  const close=iconButton(heading,tr('关闭'),'x',()=>this.closeMobileTree(),'rw-mobile-drawer-close');
  const tree=drawer.createDiv('rw-tree');const root=tree.createDiv('rw-tree-root');const rootLink=button(root,this.plugin.label(base.path),()=>this.select(base.path),'rw-link');rootLink.toggleClass('is-active',this.page.path===base.path);
  this.contextActions(root,base.path,true);
  this.tree(tree.createDiv('rw-tree-context'),base,0,true);
  for(const branch of Array.from(tree.querySelectorAll<HTMLElement>('details[data-path]')))branch.querySelector(':scope>summary')?.classList.toggle('is-active',branch.dataset.path===this.page.path);
  const path=this.page.path||'';
  if(this.app.vault.getAbstractFileByPath(path) instanceof TFile&&!Array.from(tree.querySelectorAll<HTMLElement>('.rw-path-row')).some(r=>r.dataset.path===path))this.treePagers.some(p=>p.locate(path));
  this.scrollable(tree,'mobile-tree:'+base.path);
  const selected=Array.from(tree.querySelectorAll<HTMLElement>('.rw-path-row.is-active,summary.is-active')).find(row=>row.isConnected);
  const docGroup=selected?.closest<HTMLDetailsElement>('details.rw-tree-documents');if(docGroup&&!docGroup.open){docGroup.open=true;docGroup.dispatchEvent(new Event('toggle'));}
  if(selected)window.requestAnimationFrame(()=>{if(tree.isConnected){const item=selected.getBoundingClientRect(),bounds=tree.getBoundingClientRect();if(item.top<bounds.top||item.bottom>bounds.bottom)tree.scrollTop+=item.top-bounds.top-16;}});
  // Keep the actual backdrop mounted until the complete click has been consumed.
  // Removing it at pointerdown leaks the following touch-generated click to a card.
  const backdrop=(event:Event)=>{if(event.target!==overlay)return;event.stopImmediatePropagation();if(event.type==='touchmove'||event.type==='click'||event.type==='pointercancel'){if(event.cancelable)event.preventDefault();}if(event.type==='click'&&this.mobileTreeOverlay===overlay)this.closeMobileTree(true,true);};
  for(const event of ['pointerdown','pointerup','pointercancel','touchstart','touchmove','touchend','click','contextmenu'])overlay.addEventListener(event,backdrop,{passive:false});
  drawer.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();this.closeMobileTree();}else if(event.key==='Tab'){const buttons=Array.from(drawer.querySelectorAll<HTMLElement>('button:not([disabled]),summary,[tabindex="0"]')).filter(el=>el.getClientRects().length);if(!buttons.length)return;const at=buttons.indexOf(document.activeElement as HTMLElement);if(event.shiftKey&&at<=0){event.preventDefault();buttons[buttons.length-1]?.focus();}else if(!event.shiftKey&&at===buttons.length-1){event.preventDefault();buttons[0].focus();}}});
  close.focus({preventScroll:true});
 }
 private compactActions(row:HTMLElement,actions:HTMLElement){
  const native=actions.querySelector<HTMLButtonElement>('.rw-open-native');
  const items=Array.from(actions.querySelectorAll<HTMLButtonElement>('button')).filter(b=>!b.classList.contains('rw-preview-back')&&!b.classList.contains('rw-preview-favorite')&&b!==native);
  if(!items.length)return;
  actions.addClass('rw-mobile-actions-source');
  const more=iconButton(row,tr('更多操作'),'ellipsis',()=>{const menu=workbenchMenu();for(const item of items)menu.addItem(i=>{i.setTitle((item.dataset.value?item.title:item.getAttribute('aria-label'))||item.title||item.textContent||'').setIcon(item.dataset.icon||'settings').onClick(()=>{if(!item.disabled)item.click();});if(item.dataset.checked!==undefined)i.setChecked(item.dataset.checked==='true');});const rect=more.getBoundingClientRect();menu.showAtPosition({x:rect.left,y:rect.bottom});},'rw-mobile-more');
  const tree=row.querySelector<HTMLElement>(':scope>.rw-mobile-tree-toggle');const group=row.createDiv('rw-mobile-title-actions');if(tree)group.append(tree);group.append(more);if(native)group.append(native);
  const favorite=actions.querySelector('.rw-preview-favorite');if(favorite)row.prepend(favorite);const back=actions.querySelector('.rw-preview-back');if(back)row.prepend(back);
 }
 private bindMobileTitle(row:HTMLElement,root:HTMLElement){
  const title=row.querySelector<HTMLElement>(':scope>h2,:scope>h3');if(!title)return;
  title.addClass('rw-mobile-clamped-title');title.removeAttribute('title');title.tabIndex=0;title.setAttribute('aria-label',title.textContent||'');
  const show=()=>{if(title.scrollHeight<=title.clientHeight+1||!title.isConnected||root.querySelector('.rw-title-popover-overlay'))return;
   const overlay=root.createDiv('rw-title-popover-overlay'),box=overlay.createDiv({cls:'rw-title-popover',text:title.textContent||'',attr:{role:'dialog','aria-label':tr('完整标题')}});const bounds=root.getBoundingClientRect(),anchor=title.getBoundingClientRect();const maxWidth=Math.max(0,Math.min(320,bounds.width-16));box.style.maxWidth=maxWidth+'px';box.style.left=Math.max(8,Math.min(anchor.left-bounds.left,bounds.width-maxWidth-8))+'px';box.style.top=Math.max(8,anchor.bottom-bounds.top+4)+'px';
   const close=()=>{box.remove();overlay.addClass('rw-title-popover-shield');window.setTimeout(()=>overlay.remove(),280);};
   const consume=(event:Event)=>{event.stopImmediatePropagation();if(event.type==='click'){event.preventDefault();close();}};for(const type of ['pointerdown','pointerup','touchstart','touchend','click'])overlay.addEventListener(type,consume,{passive:false});overlay.tabIndex=-1;overlay.focus({preventScroll:true});overlay.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();title.focus({preventScroll:true});}});
  };title.addEventListener('click',show);title.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();show();}});
 }
 private renderMobile(el:HTMLElement){
  const reading=this.page.kind==='path'&&this.app.vault.getAbstractFileByPath(this.page.path||'') instanceof TFile;
  el.toggleClass('rw-mobile-reading',reading);el.toggleClass('rw-mobile-nav-left',this.plugin.data.mobileNavigation==='left');
  const header=el.createDiv('rw-mobile-header');
  if(!reading&&this.page.kind!=='home')iconButton(header,tr('返回上一页'),'arrow-left',()=>this.history.length?this.back():this.go({kind:'home'}));
  if(!reading){
   const toggle=iconButton(header,tr('展开快捷面板'),'chevron-down',()=>openPanel(panel.hidden),'rw-mobile-quick-toggle');
   const panel=el.createDiv('rw-mobile-quick');panel.hidden=true;
   const openPanel=(open:boolean)=>{panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));setIcon(toggle,open?'chevron-up':'chevron-down');const label=tr(open?'收起快捷面板':'展开快捷面板');toggle.setAttribute('aria-label',label);toggle.title=label;};
   toggle.setAttribute('aria-expanded','false');
   const search=panel.createDiv('rw-mobile-search');
   this.searchInput=search.createEl('input',{type:'search',placeholder:tr('搜索工作台'),attr:{'aria-label':tr('搜索工作台')}});
   const find=()=>{openPanel(false);this.plugin.openQuick('search','',this.searchInput.value);};
   iconButton(search,tr('搜索'),'search',find);this.searchInput.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)find();});
   const create=panel.createDiv('rw-mobile-create');
   for(const [folder,label,icon] of [[false,'新建文档','file-plus'],[true,'新建文件夹','folder-plus']] as const)withLeadingIcon(button(create,tr(label),()=>{openPanel(false);new CreateItemModal(this.app,this.plugin,this.creationFolder(),folder).open();}),icon);
   let start:number|null=null;
   toggle.addEventListener('touchstart',e=>{start=e.touches[0]?.clientY??null;},{passive:true});
   toggle.addEventListener('touchend',e=>{if(start!==null){const delta=(e.changedTouches[0]?.clientY??start)-start;if(Math.abs(delta)>35){if(e.cancelable)e.preventDefault();openPanel(delta>0);}}start=null;},{passive:false});
   toggle.addEventListener('touchcancel',()=>{start=null;},{passive:true});
  }
  this.body=el.createDiv('rw-body rw-mobile-body');this.renderBody();
  {
   if(!reading&&this.body.firstElementChild?.tagName==='H2'){const title=this.body.firstElementChild;const wrap=this.body.createDiv('rw-entry-heading');title.before(wrap);wrap.append(title);}
   const heading=reading?(this.body.querySelector<HTMLElement>('.rw-preview-toolbar')||this.body.querySelector<HTMLElement>('.rw-file-preview .rw-preview-header')):(this.body.querySelector<HTMLElement>('.rw-home-heading,.rw-directory-title,.rw-entry-heading')||this.body.querySelector<HTMLElement>('h2'));
   const toggle=header.querySelector<HTMLElement>('.rw-mobile-quick-toggle'),panel=el.querySelector<HTMLElement>('.rw-mobile-quick');
   if(heading){
    const row=heading;row.addClass('rw-mobile-title-row');const back=header.querySelector('button:not(.rw-mobile-quick-toggle)');if(back)row.prepend(back);
    if(toggle&&panel){const group=row.querySelector('.rw-mobile-title-actions');if(group)group.append(toggle);else row.append(toggle);const crumbs=this.body.querySelector('.rw-breadcrumbs');if(crumbs)panel.append(crumbs);row.after(panel);}
    if(this.page.kind==='path')this.bindMobileTitle(row,el);header.remove();
   }
   if(!reading)this.scrollable(this.body,'mobile:'+this.page.kind+':'+(this.page.path||''));
  }
  const away=el.createDiv('rw-mobile-nav-backdrop');away.hidden=true;
  const nav=el.createDiv('rw-mobile-bottom');nav.setAttribute('role','navigation');nav.setAttribute('aria-label',tr('工作台导航'));
  const strip=iconButton(nav,tr('展开底栏'),'minus',()=>expand(true),'rw-mobile-nav-grip');
  const choices=nav.createDiv('rw-mobile-nav-items');let expanded=false;let timer:number|undefined;
  const scheduleCollapse=()=>{if(timer!==undefined)window.clearTimeout(timer);if(expanded)timer=window.setTimeout(()=>{if(nav.isConnected){const focused=choices.contains(document.activeElement);expand(false);if(focused)strip.focus({preventScroll:true});}},5000);};
  const expand=(open:boolean)=>{const fromGrip=document.activeElement===strip;expanded=open;away.hidden=!open;el.toggleClass('rw-mobile-nav-expanded',open);choices.hidden=!open;strip.hidden=open;strip.setAttribute('aria-expanded',String(open));if(open&&fromGrip)choices.querySelector<HTMLButtonElement>('[aria-current="page"]')?.focus({preventScroll:true});scheduleCollapse();};
  choices.addEventListener('focusin',scheduleCollapse);choices.addEventListener('keydown',scheduleCollapse);choices.addEventListener('pointerdown',scheduleCollapse);
  const section=(this.page.kind==='other'&&!!this.plugin.navigationGroups().other.length)||this.page.kind==='path'&&this.plugin.navigationGroups().other.some(item=>under(this.page.path||'',item.path))?'other':this.page.kind==='tools'?'tools':['quick','recent','favorites','domains','tags','search'].includes(this.page.kind)?'quick':'home';
  for(const [kind,label,icon] of [['home','首页','home'],['other','其他目录','folder'],['quick','快速访问','history'],['tools','工具','wrench']] as const){
   if(kind==='other'&&!this.plugin.navigationGroups().other.length)continue;
   const item=button(choices,englishUI()&&kind==='other'?'Other':englishUI()&&kind==='quick'?'Quick':tr(label),()=>{expand(false);this.go({kind});});item.setAttribute('aria-label',tr(label));item.title=tr(label);setIcon(item.createEl('span'),icon);item.toggleClass('is-active',section===kind);if(section===kind)item.setAttribute('aria-current','page');
  }
  let backdropTimer:number|undefined;const dismiss=(e:Event)=>{e.stopImmediatePropagation();if(e.type==='click'){e.preventDefault();if(expanded){expand(false);away.hidden=false;backdropTimer=window.setTimeout(()=>{if(!expanded)away.hidden=true;},280);}}};for(const type of ['pointerdown','pointerup','touchstart','touchend','click'])away.addEventListener(type,dismiss,{passive:false});
  this.body.addEventListener('pointerdown',e=>{if(expanded&&e.target&&!nav.contains(e.target as Node))expand(false);});
  expand(false);
  const disposeViewport=bindMobileViewport(el,{host:(this.app as any).mobileNavbar,active:()=>this.app.workspace.getActiveViewOfType(WorkbenchView)===this||this.app.workspace.activeLeaf===this.leaf,phone:()=>Platform.isPhone===true,autoFullscreen:()=>{const vault=this.app.vault as typeof this.app.vault&{getConfig?:(key:string)=>unknown};try{return vault.getConfig?.('autoFullScreen')===true;}catch{return false;}}});
  this.mobileViewportCleanup=(restore=false)=>{if(timer!==undefined)window.clearTimeout(timer);if(backdropTimer!==undefined)window.clearTimeout(backdropTimer);disposeViewport(restore);};
 }
 renderBody(){
  this.plugin.renderSidebars();
  const body=this.body;if(!body)return;this.clearCardLayout();this.observeCardLayout();this.captureScroll();this.clearPreview();body.empty();this.treePagers=[];this.renderedFolder='';this.renderedWorkspace='';
  if(this.page.kind!=='path')this.lastPreviewPath='';
  if(this.page.kind==='home')this.home(body);
  else if(this.page.kind==='path')this.directory(body,this.page.path);
  else if(this.page.kind==='other'){
   const heading=body.createDiv('rw-heading rw-entry-heading');heading.createEl('h2',{text:tr('其他目录')});iconButton(heading,tr('视图模式'),this.plugin.data.otherMode==='cards'?'list':'layout-grid',async()=>{this.plugin.data.otherMode=this.plugin.data.otherMode==='cards'?'list':'cards';await this.plugin.save();this.render();});
   const rows=this.plugin.navigationGroups().other;const grid=body.createDiv(this.plugin.data.otherMode==='cards'?'rw-cards rw-other-cards':'rw-entry-list rw-other-cards');
   if(!rows.length)this.empty(body,tr('暂无其他目录'));
   for(const entry of rows){const card=grid.createEl('article',{cls:'rw-card'});card.dataset.path=entry.path;const main=button(card,'',()=>this.go({kind:'path',path:entry.path}),'rw-card-main');main.createEl('h2',{text:entry.name});if(entry.description)main.createEl('p',{text:entry.description,cls:'rw-card-description'});const controls=card.createDiv('rw-card-controls');this.star(controls,entry.path);iconButton(controls,tr('编辑入口'),ENTRY_INFO_ICON,()=>new EntryEditor(this.app,this.plugin,NAV_SCOPE,entry.key).open(),'rw-entry-edit');this.contextActions(card,entry.path,true,false,{edit:()=>new EntryEditor(this.app,this.plugin,NAV_SCOPE,entry.key).open()});const more=card.querySelector<HTMLElement>(':scope>.rw-context-actions');if(more)controls.append(more);}
  }else if(this.page.kind==='quick'||this.page.kind==='tools'){
   const quick=this.page.kind==='quick';body.createEl('h2',{text:tr(quick?'快速访问':'工具')});
   const list=body.createDiv('rw-mobile-page-list');
   const row=(label:string,icon:string,run:()=>unknown)=>{const b=button(list,'',run,'rw-mobile-page-link');setIcon(b.createEl('span'),icon);b.createEl('span',{text:tr(label)});setIcon(b.createEl('span'),'chevron-right');};
   if(quick){for(const item of QUICK_ITEMS)if(item.kind!=='search'&&(item.kind!=='domains'||this.plugin.research)&&!this.plugin.data.navigation.hiddenQuick.includes(item.kind))row(item.label,item.icon,()=>this.go({kind:item.kind}));}
   else{for(const kind of this.plugin.data.tools){const item=TOOL_ITEMS.find(t=>t.kind===kind)!;row(item.label,item.icon,()=>this.plugin.openTool(kind));}if(!this.plugin.data.tools.length)this.empty(list,tr('暂无记录。'));list.createEl('h3',{text:tr('设置')});row('导航设置','settings',()=>new NavigationSettings(this.app,this.plugin).open());row('使用说明','circle-help',()=>new HelpModal(this.app,this.plugin).open());row('插件设置','sliders-horizontal',()=>this.plugin.openPluginSettings());}
  }
  else if(this.page.kind==='recent'||this.page.kind==='favorites'){
   body.createEl('h2',{text:tr(this.page.kind==='recent'?'最近打开':'收藏')});
   const paths=this.page.kind==='recent'?this.plugin.data.recent.map(v=>v.path):this.plugin.data.favorites;
   const visible=paths.filter(p=>this.plugin.isAllowed(p)&&this.app.vault.getAbstractFileByPath(p));
   if(!visible.length)this.empty(body,this.page.kind==='recent'?tr('查看 Markdown 文档后，会出现在这里。'):tr('点击笔记或目录旁的 ☆ 收藏。'));
   for(const path of visible)this.pathRow(body,path,this.page.kind==='recent'?this.plugin.data.recent.find(v=>v.path===path)?.at:undefined);
  } else if(this.page.kind==='domains'||this.page.kind==='tags'){
   body.createEl('h2',{text:tr(this.page.kind==='domains'?'按领域分类':'标签')});
   const tags=this.page.kind==='tags';const counts=new Map<string,number>();
   for(const n of this.plugin.notes)for(const s of new Set(tags?n.tags:strings(n.meta.domain)))counts.set(s,(counts.get(s)||0)+1);
   const cloud=body.createDiv('rw-shortcuts');for(const [name,count] of [...counts].sort((a,b)=>b[1]-a[1]))button(cloud,`${name} (${count})`,()=>this.go({kind:'search',query:name,field:tags?'tags':'domain'}));
   if(!counts.size)this.empty(body,tr('现有笔记尚未提供此字段。'));
  } else {
   body.createEl('h2',{text:this.page.field?`${tr(this.page.field==='tags'?'标签':'领域')}${englishUI()?': ':'：'}${this.page.query}`:tr('搜索')});
   const q=this.page.query||'';
   const notes=this.plugin.notes.filter(n=>this.page.field==='tags'?n.tags.includes(q):this.page.field==='domain'?strings(n.meta.domain).includes(q):matches(n,q));
   body.createEl('p',{text:`${notes.length} ${tr('篇笔记 · 检索现有名称与元数据')}`,cls:'rw-muted'});
   if(!this.page.field&&q.trim()){
    const folders=this.app.vault.getAllLoadedFiles().filter(f=>f instanceof TFolder&&this.plugin.isAllowed(f.path)&&f.name.toLocaleLowerCase().includes(q.toLocaleLowerCase()));
    if(folders.length){body.createEl('h3',{text:tr('项目与目录')});for(const f of folders)this.pathRow(body,f.path);}
   }
   this.noteList(body,notes);
  }
  this.welcome.sync(this.contentEl,this.page.kind==='home');
 }
 empty(el:HTMLElement,message:string){el.createEl('p',{text:message,cls:'rw-empty'});}
 home(el:HTMLElement){
  const head=el.createDiv('rw-heading rw-home-heading'),hello=head.createEl('h1',{cls:'rw-greeting',text:localizedGreeting(new Date(),this.plugin.data.nickname)});el.createEl('p',{text:[this.plugin.data.workbenchName,this.plugin.data.home.description].filter(Boolean).join(' · '),cls:'rw-muted rw-home-description'});this.clearGreeting();this.greetingTimer=window.setInterval(()=>{if(hello.isConnected)hello.textContent=localizedGreeting(new Date(),this.plugin.data.nickname);},60000);
  const fixed=el.createDiv('rw-home-fixed');this.cards(fixed,'');
  if(Platform.isMobile&&this.plugin.data.profile==='writing'){const recent=el.createDiv('rw-mobile-recent rw-recent-works');recent.createEl('h3',{text:tr('最近更新作品')});const works=this.plugin.writingWorks();for(const work of works.slice(0,6))this.pathRow(recent,work.path);if(!works.length)this.empty(recent,tr('暂无作品'));button(recent,tr('查看全部'),()=>this.plugin.openTool('works'));return;}
  if(Platform.isMobile){const recent=el.createDiv('rw-mobile-recent');recent.createEl('h3',{text:tr('最近文档')});for(const item of this.plugin.data.recent.filter(x=>this.plugin.isAllowed(x.path)&&this.app.vault.getAbstractFileByPath(x.path)).slice(0,6))this.pathRow(recent,item.path,item.at);button(recent,tr('查看全部'),()=>this.plugin.openQuick('recent'));return;}
  const modules=el.createDiv('rw-home-modules');modules.toggleClass('rw-widget-grid',this.plugin.data.homeGrid.enabled);const settings=modules.createDiv('rw-home-module-settings');iconButton(settings,tr('自定义首页内容'),'sliders-horizontal',()=>new HomeModulesModal(this.app,this.plugin).open());
  for(const kind of this.plugin.data.homeModules){const item=[...availableHomeModules(this.plugin.data.profile),...TOOL_ITEMS.filter(t=>this.plugin.data.tools.includes(t.kind))].find(x=>x.kind===kind);if(!item)continue;
   const section=modules.createEl('section',{cls:'rw-home-module'});section.dataset.module=kind;
   const size=this.plugin.data.homeGrid.sizes[kind]||'small';
   section.dataset.widgetSize=size;
   if(this.plugin.data.homeGrid.enabled)this.widgetControls(section,kind,item.label,size);
   else section.createDiv('rw-widget-heading').createEl('h3',{text:tr(item.label),attr:{title:tr(item.label)}});
   if(kind==='tasks'||kind==='timeline'||kind==='timetable'||kind==='ideas'||kind==='works'){button(section,tr('打开 ') + tr(item.label),()=>this.plugin.openTool(kind));continue;}
   if(kind==='recent'&&this.plugin.data.profile==='writing'){const works=this.plugin.writingWorks();if(!works.length)this.empty(section,tr('暂无作品'));for(const work of works.slice(0,this.plugin.data.homeGrid.enabled?(size==='large'?12:size==='wide'?6:3):6))this.pathRow(section,work.path);button(section,tr('查看全部'),()=>this.plugin.openTool('works'));continue;}
   if(kind==='recent'||kind==='favorites'){const paths=(kind==='recent'?this.plugin.data.recent.map(v=>v.path):this.plugin.data.favorites).filter(p=>this.plugin.isAllowed(p)&&this.app.vault.getAbstractFileByPath(p));if(!paths.length)this.empty(section,tr('暂无记录。'));for(const p of paths.slice(0,this.plugin.data.homeGrid.enabled?(size==='large'?12:size==='wide'?6:3):6))this.pathRow(section,p,kind==='recent'?this.plugin.data.recent.find(v=>v.path===p)?.at:undefined);button(section,tr('查看全部'),()=>this.plugin.openQuick(kind));continue;}
   const field=kind==='tags'?'tags':'domain',counts=new Map<string,number>();
   for(const n of this.plugin.notes)for(const t of new Set(field==='tags'?n.tags:strings(n.meta.domain)))counts.set(t,(counts.get(t)||0)+1);
   const cloud=section.createDiv('rw-shortcuts');for(const [name,count] of [...counts].sort((a,b)=>b[1]-a[1]).slice(0,12))button(cloud,`${name} (${count})`,()=>this.go({kind:'search',query:name,field}));
   if(!counts.size)this.empty(section,tr('现有笔记尚未提供此字段。'));button(section,tr('查看全部'),()=>this.plugin.openQuick(kind));
  }
 }
 private widgetControls(section:HTMLElement,kind:HomeModule,label:string,size:WidgetSize){
  const heading=section.createDiv('rw-widget-heading');
  heading.createEl('h3',{text:label,attr:{title:label}});
  const handle=iconButton(heading,tr('移动')+label,'grip-horizontal',()=>{},'rw-widget-handle');
  handle.title=tr('拖动调整位置，或使用左右方向键');
  handle.addEventListener('keydown',event=>{
   if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
   event.preventDefault();
   const visible=Array.from(section.parentElement!.querySelectorAll<HTMLElement>('.rw-home-module')).map(el=>el.dataset.module as HomeModule);
   const index=visible.indexOf(kind),target=visible[index+(event.key==='ArrowLeft'?-1:1)];
   if(target)void (event.key==='ArrowRight'?this.plugin.reorderWidget(target,kind):this.plugin.reorderWidget(kind,target)).then(()=>this.body.querySelector<HTMLButtonElement>('[data-module="'+kind+'"] .rw-widget-handle')?.focus({preventScroll:true}));
  });
  const resize=iconButton(heading,formatUI('调整 {label} 尺寸',{label:tr(label)}),'maximize-2',()=>{
   const menu=workbenchMenu();
   for(const [value,text] of [['small','小 · 1×1'],['wide','宽 · 2×1'],['large','大 · 2×2']] as const)
    menu.addItem(item=>item.setTitle(tr(text)).setChecked(size===value).onClick(()=>this.plugin.resizeWidget(kind,value).then(()=>this.body.querySelector<HTMLButtonElement>('[data-module="'+kind+'"] .rw-widget-size')?.focus({preventScroll:true}))));
   const rect=resize.getBoundingClientRect();menu.showAtPosition({x:rect.left,y:rect.bottom});
  },'rw-widget-size');
  resize.setAttribute('aria-haspopup','menu');
  handle.addEventListener('pointerdown',down=>{
   if(down.button!==0)return;down.preventDefault();this.cancelDrag?.();
   const doc=section.ownerDocument,win=doc.defaultView!;
   let target:HomeModule|undefined,moving=false,after=false;
   const clear=()=>{section.parentElement?.querySelectorAll('.rw-widget-drop').forEach(el=>{el.classList.remove('rw-widget-drop');delete (el as HTMLElement).dataset.dropSide;});};
   const cleanup=()=>{clear();section.classList.remove('rw-widget-dragging');doc.removeEventListener('pointermove',move,true);doc.removeEventListener('pointerup',up,true);doc.removeEventListener('pointercancel',cancel,true);doc.removeEventListener('keydown',key,true);win.removeEventListener('blur',cancel);if(this.cancelDrag===cancel)this.cancelDrag=undefined;};
   const move=(event:PointerEvent)=>{
    if(event.pointerId!==down.pointerId)return;
    if(Math.hypot(event.clientX-down.clientX,event.clientY-down.clientY)<5&&!moving)return;
    moving=true;event.preventDefault();section.classList.add('rw-widget-dragging');clear();
    const peer=doc.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('.rw-home-module');
    target=peer&&peer!==section&&peer.parentElement===section.parentElement?peer.dataset.module as HomeModule:undefined;
    if(target){const rect=peer!.getBoundingClientRect();after=event.clientY>rect.top+rect.height/2;peer!.classList.add('rw-widget-drop');peer!.dataset.dropSide=after?'after':'before';}
   };
   const up=(event:PointerEvent)=>{if(event.pointerId!==down.pointerId)return;if(moving)move(event);cleanup();if(moving&&target)void this.plugin.reorderWidget(kind,target,after).then(()=>this.body.querySelector<HTMLButtonElement>('[data-module="'+kind+'"] .rw-widget-handle')?.focus({preventScroll:true}));};
   const cancel=()=>cleanup(),key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();cancel();}};
   this.cancelDrag=cancel;doc.addEventListener('pointermove',move,{capture:true,passive:false});doc.addEventListener('pointerup',up,true);doc.addEventListener('pointercancel',cancel,true);doc.addEventListener('keydown',key,true);win.addEventListener('blur',cancel);
  });
 }
 scopedContinuations(el:HTMLElement,scope:string,exclude=''){
  const sections=el.createDiv('rw-columns rw-scoped-continuations');sections.dataset.scope=scope;
  for(const kind of ['recent','favorites'] as const){const section=sections.createDiv();section.createEl('h3',{text:kind==='recent'?tr('最近打开'):tr('收藏')});
   const paths=(kind==='recent'?this.plugin.data.recent.map(v=>v.path):this.plugin.data.favorites).filter(p=>p!==exclude&&inScope(p,scope)&&this.plugin.isAllowed(p)&&this.app.vault.getAbstractFileByPath(p));
   if(!paths.length)this.empty(section,tr('当前范围暂无记录。'));
   for(const p of paths.slice(0,6))this.pathRow(section,p,kind==='recent'?this.plugin.data.recent.find(v=>v.path===p)?.at:undefined);
   if(paths.length>6)button(section,tr('查看全部'),()=>this.plugin.openQuick(kind,scope),'rw-link');
  }
 }
 pathRow(el:HTMLElement,path:string,openedAt?:number,manage=false,edit=true){
  const f=this.app.vault.getAbstractFileByPath(path);if(!f)return;
  const row=el.createDiv('rw-path-row');row.dataset.path=path;row.toggleClass('is-active',this.page.path===path);this.star(row,path);
  const text=row.createDiv('rw-row-text');const b=button(text,`${f instanceof TFolder?'▸ ':''}${this.plugin.label(path,f.parent?.path)}`,()=>this.select(path),'rw-link');b.title=path;
  if(openedAt!==undefined){text.createDiv({text:f.parent?.path||tr('库根目录'),cls:'rw-path'});const date=text.createEl('time',{text:tr('最近打开：')+new Date(openedAt).toLocaleString(),cls:'rw-muted'});date.dateTime=new Date(openedAt).toISOString();}
  if(manage)this.contextActions(row,path,false);
  else if(edit&&f instanceof TFile&&f.extension.toLowerCase()==='md')iconButton(row,tr('在原生编辑器编辑'),'pencil',()=>this.plugin.openPath(path),'rw-row-native-edit');
 }
 contextActions(el:HTMLElement,path:string,folder:boolean,drag=true,entry?:{edit:()=>unknown;remove?:()=>unknown}){
  const f=this.app.vault.getAbstractFileByPath(path);if(!(f instanceof TFile||f instanceof TFolder)||f===this.app.vault.getRoot())return;
  el.addClass('rw-managed-node');el.dataset.managedPath=path;
  const menu=(event:MouseEvent)=>{
   event.preventDefault();event.stopPropagation();const m=workbenchMenu().setUseNativeMenu(false),run=(fn:()=>unknown)=>void Promise.resolve().then(fn).catch(e=>new Notice(uiError(e)));
   m.addItem(i=>i.setTitle(tr(folder?'进入文件夹':'打开 / 预览')).setIcon(folder?'folder-open':'file').onClick(()=>this.select(f.path)));
   if(f instanceof TFile&&f.extension.toLowerCase()==='md')m.addItem(i=>i.setTitle(tr('在原生编辑器编辑')).setIcon('pencil').onClick(()=>run(()=>this.plugin.openPath(f.path))));
   if(folder&&(this.plugin.data.profile==='research'||this.plugin.data.profile==='education')){m.addItem(i=>i.setTitle(tr(this.plugin.project(path)?'取消项目标记':'标记为项目')).setIcon('bookmark').onClick(()=>run(()=>this.plugin.markProject(path,!this.plugin.project(path)))));m.addItem(i=>i.setTitle(tr('关联已有项目概览')).setIcon('link').onClick(()=>this.plugin.chooseProjectOverview(path)));}
   if(this.plugin.data.profile==='writing'){if(folder&&this.plugin.isWritingWork(path))m.addItem(i=>i.setTitle(tr('更换关联概览')).setIcon('link').onClick(()=>this.plugin.chooseProjectOverview(path)));if(folder)m.addItem(i=>i.setTitle(tr(this.plugin.data.writingWorks.includes(path)?'取消手动作品标记':'标记为写作作品')).setIcon('book-open').onClick(()=>run(()=>this.plugin.selectWritingWork(path))));for(const [role,label] of (folder?[['volume','作为正文卷'],['container','作为正文目录'],['related','作为相关资料']]:f instanceof TFile&&f.extension==='md'?[['chapter','作为正文章节'],['related','作为相关资料']]:[]) as [WritingRole,string][])m.addItem(i=>i.setTitle(tr(label)).setIcon(({volume:'book-open',container:'folder',chapter:'file-text',related:'folder-open'} as const)[role]).setChecked(this.plugin.data.writingRoles[path]===role).onClick(()=>run(()=>this.plugin.setWritingRole(path,role))));if(this.plugin.data.writingRoles[path])m.addItem(i=>i.setTitle(tr('恢复自动识别')).setIcon('rotate-ccw').onClick(()=>run(()=>this.plugin.setWritingRole(path))));}
   if(folder)for(const directory of [false,true])m.addItem(i=>i.setTitle(tr(directory?'在此新建文件夹':'在此新建文稿')).setIcon(directory?'folder-plus':'file-plus').onClick(()=>new CreateItemModal(this.app,this.plugin,f.path,directory).open()));
   if(folder){const pin=this.plugin.navigationGroups().pinned.find(e=>e.path===f.path);m.addItem(i=>i.setTitle(tr(pin?'取消工作台常驻入口':'添加到工作台常驻入口')).setIcon(pin?'pin-off':'pin').onClick(()=>run(()=>pin?this.plugin.orderPinned(pin.key,0):this.plugin.pinFolder(f.path))));}
   if(folder){
    const other=this.plugin.navigationGroups(true).other.find(entry=>entry.path===f.path&&this.plugin.data.navigation.otherFolders.includes(entry.key)&&!this.plugin.data.navigation.hiddenOther.includes(entry.key));
    m.addItem(i=>i.setTitle(tr(other?'取消其他目录常驻入口':'添加到其他目录常驻入口')).setIcon(other?'pin-off':'folder-plus')
     .onClick(()=>run(()=>other?this.plugin.removeOtherFolder(other.key):this.plugin.addOtherFolder(f.path))));
   }
   m.addItem(i=>i.setTitle(tr(folder?'重命名真实文件夹':'重命名真实文稿')).setIcon(REAL_RENAME_ICON).onClick(()=>new RealRenameModal(this.app,this.plugin,f).open()));
   m.addItem(i=>i.setTitle(tr('移动到文件夹…')).setIcon('folder-input').onClick(()=>new MovePicker(this.app,this.plugin,f).open()));
   m.addItem(i=>i.setTitle(tr(folder?'删除真实文件夹':'删除真实文件')+'…').setIcon('trash-2').onClick(()=>new DeleteItemModal(this.app,this.plugin,f).open()));
   if(!Platform.isMobile){m.addSeparator();m.addItem(i=>i.setTitle(tr('复制真实路径')).setIcon('copy').onClick(()=>run(()=>this.plugin.copyVaultPath(f.path))));const desktop=this.plugin.hasDesktop();m.addItem(i=>i.setTitle(tr(desktop?'在系统资源管理器中显示':'系统文件操作')).setIcon('folder-search').onClick(()=>run(()=>this.plugin.desktopAction('reveal',f.path,{x:event.clientX,y:event.clientY},el.ownerDocument))));if(desktop&&!folder)m.addItem(i=>i.setTitle(tr('使用默认应用打开')).setIcon('external-link').onClick(()=>run(()=>this.plugin.desktopAction('open',f.path,{x:event.clientX,y:event.clientY},el.ownerDocument))));}
   m.addItem(i=>i.setTitle(tr(this.plugin.data.favorites.includes(f.path)?'取消收藏':'收藏')).setIcon('star').onClick(()=>run(()=>this.plugin.favorite(f.path))));
   m.addSeparator();m.addItem(i=>i.setTitle(tr('编辑入口显示信息')).setIcon(ENTRY_INFO_ICON).onClick(()=>{if(entry){entry.edit();return;}const ref=this.plugin.resolveEntry(f.path,f.parent?.path);new EntryEditor(this.app,this.plugin,ref.scope,ref.target).open();}));if(entry?.remove)m.addItem(i=>i.setTitle(tr('移除本页入口（不删除文件）')).setIcon('x').onClick(()=>run(entry.remove!)));
   m.showAtMouseEvent(event);
  };
  el.addEventListener('contextmenu',menu);const more=el.createEl('button',{cls:'rw-context-actions',attr:{'aria-label':tr('管理 ')+f.name,title:tr('管理真实名称与位置')}});more.type='button';setIcon(more,'ellipsis');more.addEventListener('click',menu);
  if(folder)el.dataset.dropFolder='true';if(!drag)return;
  // Keep directory moves inside this workbench. Pointer handling avoids the
  // browser's external/native drag loop; no mutation occurs before pointerup.
  el.draggable=false;el.addEventListener('dragstart',event=>event.preventDefault());
  el.addEventListener('pointerdown',down=>{
   if(down.button!==0||down.pointerType!=='mouse'||(down.target as HTMLElement).closest('button:not(.rw-link)'))return;
   this.cancelDrag?.();const doc=el.ownerDocument,source=f.path;let active=false,target:HTMLElement|null=null,destination:string|undefined,error='';
   const clear=()=>{this.contentEl.querySelectorAll('.is-drop-target,.is-drop-invalid,.is-dragging').forEach(e=>{e.removeClass('is-drop-target','is-drop-invalid','is-dragging');e.removeAttribute('data-drop-error');});doc.body.removeClass('rw-is-dragging');};
   const locate=(event:PointerEvent)=>{
    clear();el.addClass('is-dragging');doc.body.addClass('rw-is-dragging');destination=undefined;error='';target=doc.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-drop-folder]')||null;
    if(!target||!this.contentEl.contains(target))return;
    try{if(f.path!==source)throw Error(tr('拖动期间路径已变化，请重新拖动'));this.plugin.moveDestination(source,target.dataset.managedPath!);destination=target.dataset.managedPath;target.addClass('is-drop-target');}
    catch(e){error=uiError(e);target.addClass('is-drop-invalid');target.dataset.dropError=error;}
   };
   const blockClick=(event:MouseEvent)=>{event.preventDefault();event.stopImmediatePropagation();};
   const cleanup=()=>{clear();doc.removeEventListener('pointermove',move,true);doc.removeEventListener('pointerup',up,true);doc.removeEventListener('pointercancel',cancel,true);doc.removeEventListener('keydown',key,true);window.removeEventListener('blur',cancel);if(this.cancelDrag===cleanup)this.cancelDrag=undefined;if(active){doc.addEventListener('click',blockClick,{capture:true,once:true});window.setTimeout(()=>doc.removeEventListener('click',blockClick,true),0);}};
   const move=(event:PointerEvent)=>{if(event.pointerId!==down.pointerId)return;if(!active&&Math.hypot(event.clientX-down.clientX,event.clientY-down.clientY)<6)return;active=true;event.preventDefault();locate(event);};
   const up=(event:PointerEvent)=>{if(event.pointerId!==down.pointerId)return;if(active)locate(event);const next=destination,reason=error;cleanup();if(!active)return;event.preventDefault();if(next!==undefined)void this.plugin.moveReal(source,next).catch(e=>new Notice(uiError(e)));else if(reason)new Notice(reason);};
   const cancel=()=>cleanup();const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();cleanup();}};
   this.cancelDrag=cleanup;doc.addEventListener('pointermove',move,{capture:true,passive:false});doc.addEventListener('pointerup',up,true);doc.addEventListener('pointercancel',cancel,true);doc.addEventListener('keydown',key,true);window.addEventListener('blur',cancel);
  });
 }
 star(el:HTMLElement,path:string){const on=this.plugin.data.favorites.includes(path);const b=button(el,'',()=>this.plugin.favorite(path),'rw-star');setIcon(b,'star');b.title=on?tr('取消收藏'):tr('收藏');b.setAttribute('aria-label',tr(on?'取消收藏':'收藏')+' '+path.split('/').pop());b.setAttribute('aria-pressed',String(on));}
 creationFolder(){const f=this.page.kind==='path'?this.app.vault.getAbstractFileByPath(this.page.path||''):null;return f instanceof TFolder?(f===this.app.vault.getRoot()?'':f.path):f instanceof TFile?(f.parent===this.app.vault.getRoot()?'':f.parent?.path||''):'';}
 select(path:string){
  const f=this.app.vault.getAbstractFileByPath(path);if(f instanceof TFile&&!cardFile(f.extension)){void this.plugin.openPath(path);return;}
  this.go({kind:'path',path});
 }
 private nativeFileButton(el:HTMLElement,path:string,action:DesktopAction='reveal'){
  const available=this.plugin.hasDesktop();
  if(action==='open'&&!available)return;
  const label=available?(action==='open'?'使用默认应用打开':'在资源管理器中显示'):path?'系统文件操作':'复制库路径';
  const icon=available?(action==='open'?'external-link':'folder-search'):path?'folder-search':'copy';
  const b=iconButton(el,tr(label),icon,()=>{
   const rect=b.getBoundingClientRect();
   return this.plugin.desktopAction(action,path,{x:rect.left,y:rect.bottom},b.ownerDocument);
  },action==='open'?'rw-open-default':'rw-reveal-local');
  return b;
 }
 entryActions(header:HTMLElement,scope:string){
  const actions=header.createDiv('rw-directory-actions');
  const actual=new Set(this.plugin.children(scope).map(file=>file.path));
  const hidden=this.plugin.data.entries.filter(e=>e.scope===scope&&e.hidden&&(scope?actual.has(e.target):!!this.app.vault.getAbstractFileByPath(e.destination||e.target)&&this.plugin.isAllowed(e.destination||e.target)));
  if(scope&&hidden.length)iconButton(actions,formatUI('恢复入口（{count}）',{count:hidden.length}),'rotate-ccw',()=>new RestorePicker(this.app,this.plugin,scope,hidden.map(e=>e.target)).open(),'rw-restore-entry');
  if(!scope){const add=iconButton(actions,hidden.length?(englishUI()?`Add or restore entry (${hidden.length})`:`添加或恢复入口（${hidden.length}）`):tr('添加入口'),'folder-plus',()=>{if(!hidden.length){new CardPicker(this.app,this.plugin,scope).open();return;}const m=workbenchMenu();m.addItem(i=>i.setTitle(tr('添加入口')).setIcon('folder-plus').onClick(()=>new CardPicker(this.app,this.plugin,scope).open()));m.addItem(i=>i.setTitle(`${tr('恢复入口')} (${hidden.length})`).setIcon('rotate-ccw').onClick(()=>new RestorePicker(this.app,this.plugin,scope,hidden.map(e=>e.target)).open()));m.showAtPosition({x:add.getBoundingClientRect().left,y:add.getBoundingClientRect().bottom});},'rw-add-entry');}
  const pref=this.plugin.preference(scope);
  const choose=(label:string,options:string[][],selected:string,onChange:(v:string)=>unknown)=>{const icons:Record<string,string>={'视图模式':pref.mode==='list'?'list':'layout-grid','内容类型':'list-filter','目录排序':'arrow-up-down','排序方向':pref.direction==='desc'?'arrow-down':'arrow-up'};const b=iconButton(actions,tr(label),icons[label]||'settings-2',()=>{const menu=workbenchMenu();for(const [value,text] of options)menu.addItem(i=>i.setTitle(tr(text)).setChecked(selected===value).onClick(()=>void Promise.resolve(onChange(value)).catch(e=>new Notice(uiError(e)))));const anchor=Platform.isMobile?header.querySelector<HTMLElement>('.rw-mobile-more')||b:b;menu.showAtPosition({x:anchor.getBoundingClientRect().left,y:anchor.getBoundingClientRect().bottom});});b.dataset.value=selected;b.title=tr(label)+(englishUI()?': ':'：')+tr(options.find(o=>o[0]===selected)?.[1]||selected);setTooltip(b,b.title,{placement:'top'});};
  const update=async(patch:Partial<PagePreference>)=>{this.captureScroll();if(this.page.kind==='path'){const f=this.app.vault.getAbstractFileByPath(this.page.path||'');if(f instanceof TFile&&f.parent?.path===scope&&patch.content==='folders')this.page.path=scope;}await this.plugin.setPreference(scope,patch);this.app.workspace.requestSaveLayout();};
  choose('视图模式',[['cards','卡片'],['list','列表']],pref.mode,v=>update({mode:v as PagePreference['mode']}));
  choose('内容类型',[['all','全部'],['documents','仅文稿'],['folders','仅文件夹']],pref.content||'all',v=>update({content:v as PagePreference['content']}));
  choose('目录排序',[['display-name','按显示名称'],['real-name','按真实名称'],['created','创建日期'],['modified','最后修改日期'],['custom','自定义']],pref.sort||'real-name',v=>update({sort:v as PagePreference['sort']}));
  if(pref.sort==='custom')iconButton(actions,tr('调整顺序'),'list-ordered',()=>new DisplayOrderModal(this.app,this.plugin,scope).open());
  else choose('排序方向',[['asc','升序'],['desc','降序']],pref.direction||'asc',v=>update({direction:v as PagePreference['direction']}));
  if(!Platform.isMobile&&(!scope||this.app.vault.getAbstractFileByPath(scope) instanceof TFolder))this.nativeFileButton(actions,scope);
 }
 clearCardLayout(){this.cardLayoutObserver?.disconnect();this.cardLayoutObserver=undefined;}
 private observeCardLayout(){
  const root=this.contentEl,win=root.ownerDocument.defaultView;if(!win)return;
  const update=()=>{
   if(this.closed)return;
   const style=win.getComputedStyle(root),gutter=Platform.isMobile?0:Math.max(0,root.offsetWidth-root.clientWidth-(parseFloat(style.borderLeftWidth)||0)-(parseFloat(style.borderRightWidth)||0));
   const available=root.clientWidth-(parseFloat(style.paddingLeft)||0)-(parseFloat(style.paddingRight)||0)-gutter;
   if(available<=0)return;
   const home=browseItems(this.plugin.entrances('',this.showInactive),this.plugin.preference(''),this.plugin.data.profile==='writing'?manuscriptCompare:undefined);
   const folders=home.filter(item=>item.folder).length,documents=home.length-folders;
   const layout=uniformCardSize(available,Math.max(folders,Platform.isMobile?0:documents),this.plugin.data.cardSize,Platform.isMobile);
   for(const [key,value] of Object.entries({'--rw-unified-card-width':layout.width+'px','--rw-unified-card-height':layout.height+'px','--rw-unified-card-gap':layout.gap+'px','--rw-card-scrollbar':gutter+'px'}))if(root.style.getPropertyValue(key)!==value)root.style.setProperty(key,value);
   this.syncReadableWidth();
  };
  update();const Observer=win.ResizeObserver;if(Observer){this.cardLayoutObserver=new Observer(update);this.cardLayoutObserver.observe(root);}
 }
 syncReadableWidth(){
  const vault=this.app.vault as typeof this.app.vault&{getConfig?:(key:string)=>unknown};let unlimited=false;try{unlimited=vault.getConfig?.('readableLineLength')===false;}catch{}
  for(const pane of Array.from(this.contentEl.querySelectorAll<HTMLElement>('.rw-preview-pane:not(.rw-file-preview)'))){pane.toggleClass('rw-readable-unlimited',unlimited);pane.querySelector('.rw-preview')?.toggleClass('rw-readable-unlimited',unlimited);}
 }
 clearCardDescriptions(){this.descriptionObserver?.disconnect();}
 private observeCardDescription(el:HTMLElement){
  const win=el.ownerDocument.defaultView,Observer=win?.ResizeObserver;
  if(!win||!Observer)return;
  if(!this.descriptionObserver)this.descriptionObserver=new Observer(entries=>{
   if(this.closed)return;
   for(const entry of entries){const target=entry.target as HTMLElement;if(!target.isConnected){this.descriptionObserver?.unobserve(target);continue;}
    const line=parseFloat(win.getComputedStyle(target).lineHeight);if(!(line>0))continue;
    const lines=String(Math.max(1,Math.floor(target.clientHeight/line)));
    if(target.style.getPropertyValue('--rw-description-lines')!==lines)target.style.setProperty('--rw-description-lines',lines);
   }
  });
  this.descriptionObserver.observe(el);
 }
 cards(el:HTMLElement,scope:string,showDocuments=true){
  if(this.page.kind==='home'){const header=el.createDiv('rw-heading rw-entry-heading');header.createEl('h3',{text:tr('资料入口')});this.entryActions(header,scope);}
  const mode=this.plugin.data.views.find(v=>v.scope===scope)?.mode||'cards';
  const targets=browseItems(this.plugin.entrances(scope,this.showInactive,!showDocuments),this.plugin.preference(scope),this.plugin.data.profile==='writing'?manuscriptCompare:undefined);
  let count=0;for(const folder of [true,false]){const group=targets.filter(e=>e.folder===folder&&(folder||showDocuments));if(!group.length)continue;count+=group.length;const section=el.createEl('section',{cls:'rw-entry-section'});section.dataset.kind=folder?'folders':'documents';if(this.page.kind!=='home'||!folder)section.createEl('h3',{text:tr(folder?'文件夹':'文稿')});
  const grid=section.createDiv(mode==='cards'&&(!Platform.isMobile||folder)?'rw-cards':'rw-entry-list');grid.style.setProperty('--rw-card-count',String(group.length));grid.dataset.scope=scope;
  for(const entry of group){
   const {path,f,name,root,key,description}=entry;const card=grid.createEl('article',{cls:'rw-card'});card.dataset.path=path;card.dataset.entryKey=key;card.dataset.kind=entry.folder?'folder':'document';
   const main=button(card,'',()=>this.select(path),'rw-card-main');main.setAttribute('aria-label',tr('打开 ')+name);main.title=path;main.createEl('h2',{text:name});
   if(description){const intro=main.createEl('p',{text:description,cls:'rw-card-description',attr:{title:description}});if(mode==='cards'&&!Platform.isMobile)this.observeCardDescription(intro);}
   if(root&&this.plugin.research)main.createDiv({text:root?.meta.status?projectStatus(path,root):tr(projectStatus(path,root)),cls:'rw-muted'});
   const dates=main.createDiv('rw-card-dates');
   const details=[path];
   for(const [label,date] of [['创建',entry.ctime],['最后修改',entry.mtime]] as const){
    const valid=typeof date==='number'&&Number.isFinite(date)&&date>0;
    const text=`${tr(label)}${englishUI()?': ':'：'}${valid?new Date(date).toLocaleString():tr('暂不可用')}`;
    details.push(text);
    if(mode==='cards'&&label==='创建')continue;
    const visible=mode==='cards'&&valid?`${tr(label)}${englishUI()?': ':'：'}${new Date(date).toLocaleDateString()}`:text;
    const time=dates.createEl('time',{text:visible,cls:'rw-muted'});
    if(valid)time.dateTime=new Date(date).toISOString();
   }
   main.title=details.join('\n');
   const controls=card.createDiv('rw-card-controls');this.star(controls,path);
   const markdown=f instanceof TFile&&f.extension.toLowerCase()==='md';
   const direct=markdown||(Platform.isMobile&&!!scope&&f instanceof TFile);
   if(direct){iconButton(controls,tr(markdown?'在原生编辑器编辑':'在 Obsidian 中打开'),markdown?'pencil':'file',()=>this.plugin.openPath(path),'rw-card-native-edit');}
   else{const edit=button(controls,'',()=>new EntryEditor(this.app,this.plugin,this.plugin.resolveEntry(path,scope).scope,this.plugin.resolveEntry(path,scope).target).open(),'rw-entry-edit');setIcon(edit,ENTRY_INFO_ICON);edit.title=tr('编辑入口');edit.setAttribute('aria-label',formatUI('编辑入口 {name}',{name}));}
   if(!direct){const remove=button(controls,'',()=>this.plugin.removeCard(scope,key),'rw-entry-remove');setIcon(remove,'x');remove.title=tr('移除本页入口（不删除文件）');remove.setAttribute('aria-label',formatUI('移除本页入口 {name}',{name}));}
   this.contextActions(card,path,entry.folder,false,{edit:()=>new EntryEditor(this.app,this.plugin,this.plugin.resolveEntry(path,scope).scope,this.plugin.resolveEntry(path,scope).target).open(),remove:()=>this.plugin.removeCard(scope,key)});const more=card.querySelector<HTMLElement>(':scope>.rw-context-actions');if(more)controls.append(more);
  }
  }if(!count&&showDocuments)this.empty(el,tr('此层暂无符合条件的文件夹或文稿。'));
 }
 directory(el:HTMLElement,path?:string){
  if(!path||!this.plugin.isAllowed(path)){this.empty(el,tr('未找到可见目录或笔记。'));return;}
  let target=this.app.vault.getAbstractFileByPath(path);
  if(!target){this.empty(el,tr('所选内容已移动或不存在。'));button(el,tr('返回项目 / 首页'),()=>this.go(this.page.workspace?{kind:'path',path:this.page.workspace}:{kind:'home'}));return;}
  this.page=this.prepare(this.page);path=this.page.path!;target=this.app.vault.getAbstractFileByPath(path)!;
  const workspace=this.page.workspace;
  el.createDiv('rw-breadcrumbs');el.createDiv('rw-heading rw-directory-title');
  if(Platform.isMobile){
   if(target instanceof TFile){el.addClass('rw-mobile-document');void this.preview(el,target);return;}
   this.directoryHeading(target as TFolder);
   const heading=el.querySelector<HTMLElement>('.rw-directory-title')!,actions=heading.querySelector<HTMLElement>('.rw-directory-actions');if(actions){this.mobileTreeButton(heading,target as TFolder);this.compactActions(heading,actions);}
   if(this.plugin.isWritingWork(path!)){void this.writingContent(el,target as TFolder);return;}if(this.plugin.project(path!)){const heading=el.createDiv('rw-project-overview-heading');heading.createEl('h3',{text:tr('项目概览')});const root=this.plugin.root(path!);withLeadingIcon(button(heading,root?tr('编辑概览'):tr('创建概览'),()=>this.plugin.editOverview(path!)),root?'pencil':'file-plus');if(!root)withLeadingIcon(button(heading,tr('关联已有概览'),()=>this.plugin.chooseProjectOverview(path!)),'link');if(root){this.pathRow(el,root.path,undefined,false,false);this.metadata(el,root,['status','summary','domain','project','owner','source','created','created_at','updated','updated_at','tags'],path!);}}this.cards(el,path!,true);return;
  }
  if(workspace){
   const columns=el.createDiv('rw-directory');columns.dataset.workspace=workspace;const pane=columns.createDiv('rw-tree-pane');this.treeToolbar(pane);pane.createDiv('rw-tree');const separator=columns.createDiv('rw-tree-resize');this.bindTreeResize(separator,columns);columns.createDiv('rw-content');this.applyTreeLayout();this.updateWorkspace();
  }else if(target instanceof TFolder){this.directoryHeading(target);this.statusFilter(el);this.folderContent(el,target);}else if(target instanceof TFile){this.directoryHeading(target.parent!);void this.preview(el,target);}
 }
 directoryHeading(folder:TFolder){
  const crumbs=this.body.querySelector<HTMLElement>('.rw-breadcrumbs')!;crumbs.empty();button(crumbs,this.plugin.data.workbenchName,()=>this.go({kind:'home'}),'rw-link');let partial='';
  for(const part of folder.path.split('/').filter(Boolean)){partial=partial?partial+'/'+part:part;const pair=crumbs.createEl('span',{cls:'rw-crumb'}),separator=pair.createEl('span',{cls:'rw-crumb-separator',attr:{'aria-hidden':'true'}});setIcon(separator,'chevron-right');const dest=partial,b=button(pair,this.plugin.label(dest),()=>this.go({kind:'path',path:dest}),'rw-link');b.title=dest;}
  const head=this.body.querySelector<HTMLElement>('.rw-directory-title')!;
  head.empty();const root=folder===this.app.vault.getRoot();
  if(!root){
   if(!Platform.isMobile)iconButton(head,tr('返回上一级'),'arrow-left',()=>this.go(folder.parent&&folder.parent!==this.app.vault.getRoot()?{kind:'path',path:folder.parent.path}:{kind:'home'}),'rw-directory-up');
   this.star(head,folder.path);
  }
  head.createEl('h2',{text:root?this.app.vault.getName():this.plugin.label(folder.path,folder.parent?.path)});
  this.entryActions(head,root?'':folder.path);const actions=head.querySelector<HTMLElement>('.rw-directory-actions')!;
  if(!root){
   const ref=this.plugin.resolveEntry(folder.path,folder.parent?.path);
   const edit=iconButton(actions,tr(Platform.isMobile?'编辑入口显示信息':'编辑当前目录入口'),ENTRY_INFO_ICON,()=>new EntryEditor(this.app,this.plugin,ref.scope,ref.target).open(),Platform.isMobile?'':'rw-heading-edit');
   const reveal=actions.querySelector('.rw-reveal-local');if(reveal)reveal.before(edit);
   if(this.plugin.data.profile==='research'||this.plugin.data.profile==='education'){
    iconButton(actions,tr(this.plugin.project(folder.path)?'取消项目标记':'标记为项目'),'bookmark',()=>this.plugin.markProject(folder.path,!this.plugin.project(folder.path)));
    iconButton(actions,tr(this.plugin.root(folder.path)?'更换关联概览':'关联已有项目概览'),'link',()=>this.plugin.chooseProjectOverview(folder.path));
   }
   if(this.plugin.data.profile==='writing'&&this.plugin.isWritingWork(folder.path))iconButton(actions,tr('更换关联概览'),'link',()=>this.plugin.chooseProjectOverview(folder.path));
  }
  if(Platform.isMobile&&this.plugin.research){const action=iconButton(actions,tr('显示归档、暂停与已完成'),'archive',()=>this.setInactive(!this.showInactive));action.dataset.checked=String(this.showInactive);}
  if(this.plugin.data.profile==='writing')iconButton(actions,tr('查看相关灵感'),'lightbulb',()=>this.plugin.openTool('ideas',folder.path));
  if(this.page.workspace&&!Platform.isMobile){
   const collapsed=this.plugin.data.layout.treeCollapsed;
   const toggle=iconButton(head.querySelector<HTMLElement>('.rw-directory-actions')!,collapsed?tr('展开目录树'):tr('收起目录树'),collapsed?'panel-left-open':'panel-left-close',()=>this.setTreeCollapsed(!this.plugin.data.layout.treeCollapsed),'rw-tree-toggle');
   toggle.setAttribute('aria-expanded',String(!collapsed));this.observeTreeDirection();
  }
 }
 statusFilter(el:HTMLElement){if(!this.plugin.research)return;const label=el.createEl('label',{cls:'rw-filter'});const check=label.createEl('input',{type:'checkbox'});check.checked=this.showInactive;label.appendText(' '+tr('显示归档、暂停与已完成'));check.onchange=()=>this.setInactive(check.checked);}
 private setInactive(show:boolean){this.captureScroll();this.showInactive=show;const f=this.app.vault.getAbstractFileByPath(this.page.path||'');if(f instanceof TFile&&!this.activeNotes(f.parent?.path||'').some(n=>n.path===f.path))this.page.path=f.parent?.path;this.page=this.prepare(this.page);this.app.workspace.requestSaveLayout();Platform.isMobile?this.render():this.renderBody();}
 treeToolbar(pane:HTMLElement){
  const bar=pane.createDiv('rw-tree-toolbar');bar.createEl('h3',{text:tr('目录与文档')});
  const icon=(name:string,label:string,fn:()=>unknown)=>{const b=button(bar,'',fn,'rw-tree-tool');setIcon(b,name);b.title=tr(label);b.setAttribute('aria-label',tr(label));return b;};
  const settings=icon('sliders-horizontal','目录显示设置',()=>{const m=workbenchMenu();if(this.plugin.research)m.addItem(i=>i.setTitle(tr('显示归档、暂停与已完成')).setChecked(this.showInactive).onClick(()=>{this.captureScroll();this.showInactive=!this.showInactive;Platform.isMobile?this.render():this.renderBody();this.app.workspace.requestSaveLayout();}));m.addItem(i=>i.setTitle(tr('文稿分组')).setChecked(this.plugin.data.groupDocuments).onClick(async()=>{this.plugin.data.groupDocuments=!this.plugin.data.groupDocuments;await this.plugin.save();this.render();}));if(this.plugin.data.groupDocuments)m.addItem(i=>i.setTitle(tr('折叠/展开文稿节点')).setChecked(this.plugin.data.documentsCollapsed).onClick(()=>this.plugin.setDocumentsCollapsed(!this.plugin.data.documentsCollapsed)));m.showAtPosition({x:settings.getBoundingClientRect().left,y:settings.getBoundingClientRect().bottom});});
  icon('fold-vertical','全部收起',()=>{const tree=pane.querySelector<HTMLElement>('.rw-tree')!;for(const d of Array.from(tree.querySelectorAll<HTMLDetailsElement>('details[data-path]'))){d.open=false;d.dispatchEvent(new Event('toggle'));}this.expanded.clear();this.app.workspace.requestSaveLayout();});
  icon('arrow-up-to-line','目录树返回顶部',()=>this.treeJump(false));icon('arrow-down-to-line','目录树直达真实底部',()=>this.treeJump(true));
 }
 clearTreeDirection(){this.directionObserver?.disconnect();}
 private updateTreeDirection(toggle:HTMLElement,collapsed:boolean){
  const vertical=toggle.ownerDocument.defaultView?.getComputedStyle(toggle).getPropertyValue('--rw-tree-axis').trim()==='vertical';
  setIcon(toggle,vertical?(collapsed?'panel-top-open':'panel-top-close'):(collapsed?'panel-left-open':'panel-left-close'));
 }
 private observeTreeDirection(){
  this.directionObserver?.disconnect();
  const update=()=>{const toggle=this.body.querySelector<HTMLElement>('.rw-tree-toggle');if(toggle)this.updateTreeDirection(toggle,this.plugin.data.layout.treeCollapsed);};
  update();const Observer=this.contentEl.ownerDocument.defaultView?.ResizeObserver;
  if(Observer){this.directionObserver=new Observer(update);this.directionObserver.observe(this.contentEl);}
 }
 applyTreeLayout(){const shell=this.body?.querySelector<HTMLElement>('.rw-directory');if(!shell)return;const layout=this.plugin.data.layout;shell.style.setProperty('--rw-tree-width',layout.treeWidth+'px');shell.toggleClass('rw-tree-collapsed',layout.treeCollapsed);const pane=shell.querySelector<HTMLElement>('.rw-tree-pane')!,handle=shell.querySelector<HTMLElement>('.rw-tree-resize')!;pane.setAttribute('aria-hidden',String(layout.treeCollapsed));handle.setAttribute('aria-valuenow',String(layout.treeWidth));}
 async setTreeCollapsed(collapsed:boolean){
  this.captureScroll();const tree=this.body.querySelector<HTMLElement>('.rw-tree');if(tree)this.recordScroll(tree);const key=tree?.dataset.scrollKey,scroll=key?this.scrolls[key]??0:tree?.scrollTop??0;
  this.plugin.data.layout.treeCollapsed=collapsed;this.applyTreeLayout();if(tree&&!collapsed)tree.scrollTop=scroll;
  const target=this.app.vault.getAbstractFileByPath(this.page.path||'');
  if(collapsed&&target instanceof TFile&&target.parent&&this.autoPreviewFolder(target.parent)){
   this.plugin.remember(target.parent.path,target.path);
   this.page=this.prepare({kind:'path',path:target.parent.path});this.updateWorkspace();
  }else if(target instanceof TFolder){
   this.page=this.prepare(this.page);this.updateWorkspace();
  }
  this.app.workspace.requestSaveLayout();
  const toggle=this.body.querySelector<HTMLButtonElement>('.rw-tree-toggle');if(toggle){const label=tr(collapsed?'展开目录树':'收起目录树');this.updateTreeDirection(toggle,collapsed);toggle.title=label;toggle.setAttribute('aria-label',label);toggle.setAttribute('aria-expanded',String(!collapsed));}
  await this.plugin.save();}
 bindTreeResize(handle:HTMLElement,shell:HTMLElement){
  handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-label',tr('调整目录树宽度'));handle.setAttribute('aria-orientation','vertical');handle.setAttribute('aria-valuemin','160');handle.setAttribute('aria-valuemax','520');
  const resize=(width:number)=>{this.plugin.data.layout.treeWidth=Math.round(Math.max(160,Math.min(520,Math.max(160,shell.clientWidth-260),width)));this.applyTreeLayout();};
  handle.addEventListener('keydown',e=>{if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;e.preventDefault();resize(this.plugin.data.layout.treeWidth+(e.key==='ArrowLeft'?-16:16));void this.plugin.save();});
  handle.addEventListener('pointerdown',down=>{
   if(down.button!==0)return;down.preventDefault();this.cancelResize?.();const doc=handle.ownerDocument,win=doc.defaultView!,start=down.clientX,width=this.plugin.data.layout.treeWidth;
   const move=(e:PointerEvent)=>{if(e.pointerId===down.pointerId){e.preventDefault();resize(width+e.clientX-start);}};
   const cleanup=()=>{doc.removeEventListener('pointermove',move,true);doc.removeEventListener('pointerup',up,true);doc.removeEventListener('pointercancel',cancel,true);doc.removeEventListener('keydown',key,true);win.removeEventListener('blur',cancel);if(this.cancelResize===cancel)this.cancelResize=undefined;};
   const up=(e:PointerEvent)=>{if(e.pointerId===down.pointerId){cleanup();void this.plugin.save();}},cancel=()=>{cleanup();resize(width);},key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();cancel();}};
   this.cancelResize=cancel;doc.addEventListener('pointermove',move,{capture:true,passive:false});doc.addEventListener('pointerup',up,true);doc.addEventListener('pointercancel',cancel,true);doc.addEventListener('keydown',key,true);win.addEventListener('blur',cancel);
  });
 }
 private selectedTreePath='';
 updateWorkspace(){
  const path=this.page.path!,workspace=this.page.workspace!;const target=this.app.vault.getAbstractFileByPath(path),base=this.app.vault.getAbstractFileByPath(workspace);
  if(!target||!(base instanceof TFolder))return;
  const folder=target instanceof TFolder?target:target.parent!;this.directoryHeading(folder);
  const tree=this.body.querySelector<HTMLElement>('.rw-tree')!,content=this.body.querySelector<HTMLElement>('.rw-content')!;
  const project=this.plugin.project(workspace);
  if(this.renderedWorkspace!==workspace){
   tree.empty();this.treePagers=[];const root=tree.createDiv('rw-tree-root');button(root,project?tr('项目概览'):this.plugin.label(workspace,base.parent?.path),()=>this.select(workspace),'rw-link');this.contextActions(root,base.path,true);
   const context=tree.createDiv('rw-tree-context');this.tree(context,base,0,true);
   this.renderedFolder=folder.path;this.renderedWorkspace=workspace;
   const key='tree:'+workspace;if(this.scrolls[key]===undefined)this.scrolls[key]=this.scrolls[key+':'+folder.path]||0;this.scrollable(tree,key);
  }
  // Keep the context tree and its pagers alive when only the selected file's
  // parent changes. Open required saved ancestors without rebuilding or focus.
  const ancestors:string[]=[];let parent=target instanceof TFolder?target:target.parent;while(parent&&under(parent.path,workspace)){ancestors.unshift(parent.path);parent=parent.parent;}
  for(const path of ancestors){const branch=Array.from(tree.querySelectorAll<HTMLDetailsElement>('details[data-path]')).find(d=>d.dataset.path===path);if(branch&&!branch.open&&this.expanded.has(path)){branch.open=true;branch.dispatchEvent(new Event('toggle'));}}
  if(this.selectedTreePath&&this.selectedTreePath!==path){
   if(this.plugin.data.keepTreeBranches){
    for(const ancestor of ancestors){this.expanded.add(ancestor);this.collapsedBranches.delete(ancestor);
     const branch=Array.from(tree.querySelectorAll<HTMLDetailsElement>('details[data-path]')).find(d=>d.dataset.path===ancestor);
     if(branch&&!branch.open){branch.open=true;branch.dispatchEvent(new Event('toggle'));}
    }
   }else{
    this.expanded=new Set(ancestors);this.collapsedBranches.clear();
    for(const branch of Array.from(tree.querySelectorAll<HTMLDetailsElement>('details[data-path]'))){
     branch.open=under(path,branch.dataset.path!);branch.dispatchEvent(new Event('toggle'));
    }
   }
  }
  this.selectedTreePath=path;
  for(const row of Array.from(tree.querySelectorAll<HTMLElement>('[data-path]'))){
   const current=row.dataset.path===path;
   row.toggleClass('is-active',current&&row.tagName!=='DETAILS'&&!row.classList.contains('rw-tree-children'));
   if(row.tagName==='DETAILS')row.querySelector(':scope>summary')?.classList.toggle('is-active',current);
   if(!current)row.removeClass('is-located');
  }
  this.clearCardDescriptions();this.clearPreview();content.empty();content.toggleClass('has-preview',target instanceof TFile);content.dataset.scrollKey='content:'+path;
  if(target instanceof TFile){void this.preview(content,target).then(()=>{if(this.page.path===path)content.scrollTop=this.scrolls['content:'+path]||0;});}
  else {
   this.lastPreviewPath='';
   if(!this.plugin.isWritingWork(path)&&this.plugin.project(path)){const heading=content.createDiv('rw-project-overview-heading');heading.createEl('h3',{text:tr('项目概览')});const root=this.plugin.root(path);withLeadingIcon(button(heading,root?tr('编辑概览'):tr('创建概览'),()=>this.plugin.editOverview(path),'rw-button rw-edit-overview'),root?'pencil':'file-plus');if(!root)withLeadingIcon(button(heading,tr('关联已有概览'),()=>this.plugin.chooseProjectOverview(path!)),'link');if(root){this.pathRow(content,root.path,undefined,false,false);this.metadata(content,root,['status','summary','domain','project','owner','source','created','created_at','updated','updated_at','tags'],path!);}else this.empty(content,tr('尚未找到 Project Root；点击创建概览填写属性。'));}
   this.folderContent(content,target as TFolder);
  }
  if(!content.dataset.scrollBound){content.dataset.scrollBound='true';content.addEventListener('scroll',()=>{this.scrolls[content.dataset.scrollKey!]=content.scrollTop;this.app.workspace.requestSaveLayout();});}
  content.scrollTop=this.scrolls['content:'+path]||0;
 }
 folderContent(el:HTMLElement,folder:TFolder){
  if(this.plugin.isWritingWork(folder.path)){void this.writingContent(el,folder);return;}
  if(!Platform.isMobile&&!this.plugin.children(folder.path).length){const empty=el.createDiv('rw-empty-directory');empty.createEl('p',{text:tr('此目录暂无内容'),cls:'rw-muted'});return;}
  this.cards(el,folder.path,this.plugin.data.layout.treeCollapsed);if(this.plugin.data.profile!=='writing')this.scopedContinuations(el,folder.path);
  const attachments=this.plugin.preference(folder.path).content&&this.plugin.preference(folder.path).content!=='all'?[]:this.plugin.children(folder.path).filter(f=>f instanceof TFile&&!cardFile(f.extension));
  if(attachments.length){el.createEl('h3',{text:tr('附件（原生打开）')});for(const f of attachments.slice(0,20))this.pathRow(el,f.path);if(attachments.length>20)el.createEl('p',{text:tr('更多文件可在左侧目录树中浏览。'),cls:'rw-muted'});}
 }
 private async writingContent(el:HTMLElement,folder:TFolder){
  const path=folder.path,plugin=this.plugin,root=plugin.writingRoot(path);const structure=plugin.workStructure(path);
  const panel=el.createDiv('rw-writing-work');const overview=panel.createDiv('rw-writing-overview');const heading=overview.createDiv('rw-project-overview-heading');heading.createEl('h3',{text:tr('作品概览')});
  withLeadingIcon(button(heading,root?tr('编辑概览'):tr('创建概览'),()=>plugin.editOverview(path)),root?'pencil':'file-plus');if(!root)withLeadingIcon(button(heading,tr('关联已有概览'),()=>plugin.chooseProjectOverview(path)),'link');
  if(plugin.label(path,folder.parent?.path)!==folder.name)overview.createEl('p',{text:folder.name,cls:'rw-muted'});
  const description=value(root?.meta.summary)||value(root?.meta.description)||plugin.entry(folder.parent?.path||'',path)?.description||'';
  const summaryText=overview.createEl('p',{text:description||tr('暂无作品简介'),cls:description?'rw-writing-summary':'rw-muted'});
  if(root&&!value(root.meta.summary)&&!value(root.meta.description)){const file=this.app.vault.getAbstractFileByPath(root.path);if(file instanceof TFile)void this.app.vault.cachedRead(file).then(raw=>{const legacy=workSummary(root.meta,raw);if(legacy&&summaryText.isConnected){summaryText.textContent=legacy;summaryText.className='rw-writing-summary';}}).catch(()=>{});}
  const all=[...structure.chapters,...structure.volumes.flatMap(v=>v.chapters)];const {created,modified}=plugin.overviewDates(path,root);
  const facts=overview.createDiv('rw-writing-facts');const fact=(label:string,text:string)=>{const cell=facts.createDiv();cell.createEl('small',{text:tr(label)});return cell.createEl('strong',{text});};fact('创建',created||tr('暂不可用'));fact('最后修改',modified||tr('暂不可用'));fact('章节数',String(all.length));fact('卷数',String(structure.volumes.length));const total=fact('全文字数',tr('统计中…'));const label=total.parentElement!.querySelector('small')!;const details=label.createEl('details',{cls:'rw-writing-count-help'});const summary=details.createEl('summary',{attr:{'aria-label':tr('字数统计说明'),title:tr('字数统计说明')}});setIcon(summary,'info');const explanation=details.createDiv({cls:'rw-writing-count-popup',text:tr('正文计数：中日韩字符逐字、其他语言按词；排除 YAML、Markdown 结构及相关资料。')+' '+tr('无法读取的章节标为统计未完成，汇总为部分统计。')});details.addEventListener('toggle',()=>{if(!details.open)return;explanation.style.transform='';const box=explanation.getBoundingClientRect(),bounds=el.getBoundingClientRect();const shift=box.left<bounds.left+6?bounds.left+6-box.left:box.right>bounds.right-6?bounds.right-6-box.right:0;if(shift)explanation.style.transform='translateX('+shift+'px)';});
  const list=panel.createDiv('rw-writing-chapters');list.createEl('h3',{text:tr('章节')});const labels=new Map<string,HTMLElement>();const groups:{paths:string[];label:HTMLElement}[]=[];
  const chapter=(inside:HTMLElement,item:WritingItem)=>{const row=inside.createDiv('rw-writing-chapter');const main=button(row,'',()=>this.select(item.path),'rw-writing-chapter-main');main.createEl('strong',{text:plugin.label(item.path)});const subtitle=main.createDiv('rw-writing-chapter-meta');const count=subtitle.createEl('span',{text:tr('统计中…')});labels.set(item.path,count);const f=this.app.vault.getAbstractFileByPath(item.path);if(f instanceof TFile&&f.stat.mtime>0)subtitle.createEl('time',{text:new Date(f.stat.mtime).toLocaleDateString()});const summary=value(item.meta?.summary);if(summary)main.createEl('small',{text:summary,cls:'rw-muted'});iconButton(row,tr('编辑文稿'),'pencil',()=>plugin.openPath(item.path),'rw-chapter-edit');this.star(row,item.path);this.contextActions(row,item.path,false,false);};
  for(const item of structure.chapters)chapter(list,item);
  for(const volume of structure.volumes){const section=list.createEl('details',{cls:'rw-writing-volume'});section.open=!plugin.documentsCollapsedFor(volume.path);const title=section.createEl('summary');title.createEl('strong',{text:plugin.label(volume.path)});const label=title.createEl('span',{text:tr('统计中…'),cls:'rw-muted'});groups.push({paths:volume.chapters.map(i=>i.path),label});section.addEventListener('toggle',()=>{if(section.isConnected&&plugin.documentsCollapsedFor(volume.path)===section.open)void plugin.setDocumentsCollapsed(!section.open,volume.path);});const inside=section.createDiv('rw-writing-volume-rows');for(const item of volume.chapters)chapter(inside,item);}
  if(!all.length)this.empty(list,tr('暂未识别正文；可通过目录菜单指定章节或卷。'));
  const related=panel.createDiv('rw-writing-related');related.createEl('h3',{text:tr('相关资料')});for(const item of structure.related.filter(i=>i.path!==root?.path)){const row=related.createDiv('rw-writing-chapter');button(row,plugin.label(item.path),()=>this.select(item.path),'rw-writing-chapter-main');this.contextActions(row,item.path,item.folder,false);}withLeadingIcon(button(related,tr('查看相关灵感'),()=>plugin.openTool('ideas',path)),'lightbulb');
  const stats=new Map<string,number>();for(let offset=0;offset<all.length;offset+=8){if(!panel.isConnected)return;await Promise.all(all.slice(offset,offset+8).map(async item=>{try{const f=this.app.vault.getAbstractFileByPath(item.path);if(!(f instanceof TFile))return;const count=await plugin.manuscriptCount(f);stats.set(item.path,count);labels.get(item.path)?.setText(formatUI('{count} 字',{count:count.toLocaleString(englishUI()?'en-US':'zh-CN')}));}catch{labels.get(item.path)?.setText(tr('统计未完成'));}}));}
  if(!panel.isConnected)return;const sum=(paths:string[])=>paths.reduce((n,p)=>n+(stats.get(p)??0),0);const status=(paths:string[])=>paths.every(p=>stats.has(p))?formatUI('{count} 字',{count:sum(paths).toLocaleString(englishUI()?'en-US':'zh-CN')}):formatUI('{count} 字（部分统计）',{count:sum(paths).toLocaleString(englishUI()?'en-US':'zh-CN')});for(const group of groups)group.label.setText(formatUI('{count} 章',{count:group.paths.length})+' · '+status(group.paths));total.setText(status(all.map(i=>i.path)));
 }
 tree(el:HTMLElement,folder:TFolder,depth:number,context=false){
  const children=this.plugin.browseChildren(folder.path,this.showInactive),documents=children.filter(x=>!x.folder).map(x=>x.path);
  for(const {f:original} of children){
   let f=original;
   if(f instanceof TFolder){
    const names=[this.plugin.label(f.path,folder.path)];
    if(!context&&!this.plugin.project(this.page.workspace||''))for(;;){const c=this.plugin.children(f.path);if(c.length!==1||!(c[0] instanceof TFolder))break;f=c[0];names.push(this.plugin.label(f.path,f.parent?.path));}
    const branch=f as TFolder;const d=el.createEl('details');d.dataset.path=branch.path;d.open=this.expanded.has(branch.path)||!this.collapsedBranches.has(branch.path)&&under(this.page.path||'',branch.path);const summary=d.createEl('summary');
    const link=button(summary,names.join(' / '),()=>this.select(branch.path),'rw-link');link.title=branch.path;link.addEventListener('click',e=>e.preventDefault());
    this.contextActions(summary,branch.path,true);
    const inside=d.createDiv('rw-tree-children');let loaded=false;const load=()=>{if(d.open&&!loaded){loaded=true;this.tree(inside,branch,depth+1,context);}};
    d.addEventListener('toggle',()=>{if(!d.isConnected)return;if(d.open){this.expanded.add(branch.path);this.collapsedBranches.delete(branch.path);}else{this.expanded.delete(branch.path);this.collapsedBranches.add(branch.path);}load();this.app.workspace.requestSaveLayout();});load();
   }
  }
  this.pagedRows(el,documents,(target,path)=>this.pathRow(target,path,undefined,true),folder.path);
 }
 pagedRows(el:HTMLElement,paths:string[],render:(el:HTMLElement,path:string)=>void,key=el.dataset.pageScope||''){
  if(!paths.length)return;
  const group=this.plugin.data.groupDocuments?el.createEl('details',{cls:'rw-tree-documents'}):el.createDiv('rw-tree-documents rw-tree-documents-flat');group.dataset.documentScope=key;if(group.tagName==='DETAILS'){const details=group as HTMLDetailsElement;details.open=!this.plugin.documentsCollapsedFor(key);group.createEl('summary',{text:englishUI()?`Documents (${paths.length})`:`文稿（${paths.length}）`});group.addEventListener('toggle',()=>{if(group.isConnected&&this.plugin.documentsCollapsedFor(key)===details.open)void this.plugin.setDocumentsCollapsed(!details.open,key);});}const before=group.createDiv('rw-page-before'),rows=group.createDiv('rw-paged-rows'),controls=group.createDiv('rw-page-controls');let start=Math.min(this.pageOffsets[key]||0,Math.max(0,paths.length-80)),index=start;
  const paintControls=()=>{before.empty();controls.empty();el.dataset.pageStart=String(start);el.dataset.pageTotal=String(paths.length);this.pageOffsets[key]=start;
   if(start>0)button(before,formatUI('上一批（前面 {count} 篇）',{count:start}),()=>seek(Math.max(0,start-80)),'rw-link rw-load-previous');
   if(index<paths.length)button(controls,formatUI('显示更多（剩余 {count} 篇）',{count:paths.length-index}),append,'rw-link rw-load-more');else if(paths.length>80)controls.createEl('span',{text:tr('已到底'),cls:'rw-muted rw-list-end'});
  };
  const append=()=>{if(index-start>=240){start=index;rows.empty();}const existing=new Set(Array.from(el.querySelectorAll<HTMLElement>('.rw-path-row')).map(row=>row.dataset.path));for(const path of paths.slice(index,index+80))if(!existing.has(path)){render(rows,path);existing.add(path);}index=Math.min(index+80,paths.length);paintControls();};
  const seek=(offset:number)=>{start=offset;index=offset;rows.empty();append();this.app.workspace.requestSaveLayout();};
  this.treePagers.push({el:group,first:()=>seek(0),last:()=>seek(Math.max(0,paths.length-80)),locate:path=>{const at=paths.indexOf(path);if(at<0)return false;seek(Math.floor(at/80)*80);return true;}});append();
 }
 treeJump(end:boolean){const tree=this.body.querySelector<HTMLElement>('.rw-tree');if(!tree)return;
  const visible=this.treePagers.filter(p=>p.el.isConnected&&tree.contains(p.el)&&!Array.from(tree.querySelectorAll('details')).some(d=>!d.open&&d.contains(p.el)));
  if(end)visible[visible.length-1]?.last();else for(const p of visible)p.first();
  tree.scrollTop=end?tree.scrollHeight:0;this.recordScroll(tree);this.app.workspace.requestSaveLayout();
 }
 clearPreview(){this.previewEpoch++;if(this.previewComponent){this.removeChild(this.previewComponent);this.previewComponent=undefined;}}
 async locateDirectory(path:string){
  if(!this.plugin.isDocument(path))return false;if(Platform.isMobile){const file=this.app.vault.getAbstractFileByPath(path);if(file?.parent){this.go({kind:'path',path:file.parent.path});return true;}return false;}this.captureScroll();
  if(this.page.kind!=='path'||this.page.path!==path||!this.body.querySelector('.rw-tree'))this.go({kind:'path',path});
  const file=this.app.vault.getAbstractFileByPath(path) as TFile,tree=this.body.querySelector<HTMLElement>('.rw-tree');if(!tree)return false;
  const chain:TFolder[]=[];let parent=file.parent;while(parent){chain.unshift(parent);if(parent.path===this.page.workspace||parent===this.app.vault.getRoot())break;parent=parent.parent;}
  for(const folder of chain){if(this.page.path!==path||!tree.isConnected)return false;const branch=Array.from(tree.querySelectorAll<HTMLDetailsElement>('details[data-path]')).find(d=>d.dataset.path===folder.path);if(branch){branch.open=true;branch.dispatchEvent(new Event('toggle'));this.expanded.add(folder.path);}}
  const find=()=>Array.from(tree.querySelectorAll<HTMLElement>('.rw-path-row')).find(row=>row.dataset.path===path&&!row.closest('.rw-document-list'));
  let row=find();if(!row){this.treePagers.some(p=>p.locate(path));row=find();}
  if(!row){const branch=Array.from(tree.querySelectorAll<HTMLDetailsElement>('details[data-path]')).find(d=>d.dataset.path===file.parent?.path),inside=branch?.querySelector<HTMLElement>(':scope>.rw-tree-children')||tree;this.pathRow(inside,path,undefined,true);row=find();}
  if(!row)return false;const group=row.closest<HTMLDetailsElement>('.rw-tree-documents');if(group){group.open=true;group.dispatchEvent(new Event('toggle'));}tree.querySelectorAll('.is-located').forEach(e=>e.removeClass('is-located'));row.addClass('is-active','is-located');row.tabIndex=-1;
  const rect=row.getBoundingClientRect(),bounds=tree.getBoundingClientRect();if(rect.top<bounds.top+8)tree.scrollTop+=rect.top-bounds.top-8;else if(rect.bottom>bounds.bottom-8)tree.scrollTop+=rect.bottom-bounds.bottom+8;
  this.recordScroll(tree);row.focus({preventScroll:true});this.app.workspace.requestSaveLayout();return true;
 }
 async preview(el:HTMLElement,file:TFile){
  if(file.extension.toLowerCase()!=='md'){await this.filePreview(el,file);return;}
  const epoch=this.previewEpoch;const component=this.addChild(new Component());this.previewComponent=component;
  const pane=el.createDiv('rw-preview-pane');const header=pane.createDiv('rw-preview-header');const head=header.createDiv('rw-preview-toolbar');head.createEl('h3',{text:this.plugin.label(file.path,file.parent?.path),attr:{title:this.plugin.label(file.path,file.parent?.path)}});
  const actions=header.createDiv('rw-preview-actions');
  const action=(label:string,run:()=>unknown,cls:string,tip:string)=>{const icons:Record<string,string>={'返回':'arrow-left','打开':'pencil','定位到目录':'list-tree','定位到文件树':'folder-open','资源管理器':'folder-search','收藏':'star','取消收藏':'star','↑':'arrow-up-to-line'};const b=iconButton(actions,tr(label),icons[label]||'ellipsis',run,cls);actionTip(b,tip,component);b.setAttribute('aria-label',tr(label));return b;};
  if(Platform.isMobile||!this.body.querySelector('.rw-directory-up')){const back=action('返回',()=>this.history.length?this.back():this.go(file.parent&&file.parent!==this.app.vault.getRoot()?{kind:'path',path:file.parent.path}:{kind:'home'}),'rw-preview-back','返回工作台上一页，保留目录与预览浏览位置');back.disabled=false;}
  const edit=action('打开',()=>this.plugin.openPath(file.path),'rw-open-native','预览为只读；打开此文稿进入 Obsidian 原生编辑器');if(Platform.isMobile){edit.setAttribute('aria-label',tr('编辑文稿'));edit.title=tr('编辑文稿');setTooltip(edit,tr('编辑文稿'));}
  action('定位到目录',()=>this.locateDirectory(file.path),'rw-locate-directory','在工作台中间目录上下文展开并定位当前文稿');
  action('定位到文件树',()=>this.plugin.locateNative(file.path),'rw-locate-native','在左下 Obsidian 原生 Files 文件树展开并定位当前文稿');
  if(!Platform.isMobile)this.nativeFileButton(actions,file.path);
  if(this.plugin.data.profile==='writing')iconButton(actions,tr('查看相关灵感'),'lightbulb',()=>this.plugin.openTool('ideas',file.path));
  const favored=this.plugin.data.favorites.includes(file.path),favorite=action(favored?'取消收藏':'收藏',()=>this.plugin.favorite(file.path),'rw-preview-favorite',favored?'取消收藏当前文稿，并同步收藏页':'收藏当前文稿，并同步收藏页');favorite.setAttribute('aria-pressed',String(favored));
  const stage=pane.createDiv('rw-preview-stage');const body=stage.createDiv('rw-preview-scroll');body.dataset.scrollPending='true';const key='preview:'+file.path,saved=this.scrolls[key]??this.scrolls['content:'+file.path]??0;this.scrolls[key]=saved;this.scrollable(body,key);let moved=false;for(const event of ['wheel','touchstart','pointerdown'])body.addEventListener(event,()=>moved=true,{passive:true});const restore=()=>{if(epoch===this.previewEpoch&&!moved){body.scrollTop=saved;this.scrolls[key]=saved;}};
  const top=action('↑',()=>{moved=true;body.scrollTop=0;body.dispatchEvent(new Event('scroll'));},'rw-preview-top','返回当前预览文稿顶部');top.setAttribute('aria-label',tr('返回预览顶部'));if(Platform.isMobile){const ref=this.plugin.resolveEntry(file.path,file.parent?.path);iconButton(actions,tr('编辑入口显示信息'),ENTRY_INFO_ICON,()=>new EntryEditor(this.app,this.plugin,ref.scope,ref.target).open());if(file.parent)this.mobileTreeButton(head,file.parent);this.compactActions(head,actions);}
  const chapterCount=this.plugin.isManuscriptChapter(file.path)?header.createDiv({cls:'rw-preview-chapter-count rw-muted',text:tr('统计中…')}):undefined;
  const preview=body.createDiv('rw-preview markdown-rendered');preview.dataset.path=file.path;
  // Read native readable-line preference when exposed by this Obsidian version.
  const vault=this.app.vault as typeof this.app.vault & {getConfig?:(key:string)=>unknown};
  let readable:unknown;try{readable=vault.getConfig?.('readableLineLength');}catch{}
  preview.toggleClass('rw-readable-unlimited',readable===false);pane.toggleClass('rw-readable-unlimited',readable===false);
  // Intercept internal links before native navigation; never create unresolved targets.
  preview.addEventListener('click',e=>{
   const target=e.target as HTMLElement;
   if(target.closest('input,textarea,select,[contenteditable="true"]')){e.preventDefault();e.stopImmediatePropagation();return;}
   const a=target.closest('a.internal-link') as HTMLAnchorElement|null;if(!a)return;
   const selection=preview.ownerDocument.getSelection();if(selection&&!selection.isCollapsed&&selection.anchorNode&&preview.contains(selection.anchorNode)){e.preventDefault();e.stopImmediatePropagation();return;}
   e.preventDefault();e.stopImmediatePropagation();
   const link=parseLinktext(a.dataset.href||a.getAttribute('href')||'');const dest=link.path?this.app.metadataCache.getFirstLinkpathDest(link.path,file.path):file;
   if(!dest||!this.plugin.isAllowed(dest.path)){new Notice(tr('目标不存在或已被排除。'));return;}
   if(dest.path===file.path&&link.subpath){const heading=link.subpath.replace(/^#/, '');const found=Array.from(preview.querySelectorAll('h1,h2,h3,h4,h5,h6')).find(h=>h.textContent===heading);found?.scrollIntoView({block:'start'});}
   else this.select(dest.path);
  },true);
  try{
   const raw=await this.app.vault.cachedRead(file);if(epoch!==this.previewEpoch)return;
   if(chapterCount)chapterCount.setText(formatUI('{count} 字',{count:(await this.plugin.manuscriptCount(file,raw)).toLocaleString(englishUI()?'en-US':'zh-CN')}));
   await MarkdownRenderer.render(this.app,raw,preview,file.path,component);if(epoch!==this.previewEpoch)return;
   // Restored views can render before Obsidian reattaches this plugin's CSS.
   for(let i=0;i<12&&getComputedStyle(body).overflowY!=='auto';i++){await new Promise(r=>window.setTimeout(r,20));if(epoch!==this.previewEpoch)return;}
   body.dataset.scrollPending='false';restore();preview.querySelectorAll('img').forEach(img=>img.addEventListener('load',restore,{once:true}));
   previewNavigation(stage,body,preview,cleanup=>component.register(cleanup),()=>{moved=true;},tr);
   this.plugin.remember(file.parent?.path||'',file.path);if(this.lastPreviewPath!==file.path){this.lastPreviewPath=file.path;this.plugin.track(file.path);}
   preview.querySelectorAll('input,textarea,select').forEach(e=>(e as HTMLInputElement).disabled=true);
   if(chapterCount){const chapters=this.plugin.manuscriptSequence(file.path),at=chapters.indexOf(file.path),nextPath=at>=0?chapters[at+1]:undefined;const footer=body.createDiv('rw-chapter-next');if(nextPath){const advance=()=>{if(epoch!==this.previewEpoch||!body.isConnected)return;const sequence=this.plugin.manuscriptSequence(file.path),index=sequence.indexOf(file.path),destination=index>=0?sequence[index+1]:undefined;if(destination){this.scrolls['preview:'+destination]=0;this.select(destination);}};button(footer,tr('下一章')+' · '+this.plugin.label(nextPath),advance);if(Platform.isMobile){let start:{x:number;y:number;time:number}|undefined;const atEnd=()=>body.scrollTop>=body.scrollHeight-body.clientHeight-2;body.addEventListener('touchstart',event=>{const t=event.touches[0];start=atEnd()&&preview.clientHeight>body.clientHeight&&event.touches.length===1?{x:t.clientX,y:t.clientY,time:Date.now()}:undefined;},{passive:true});body.addEventListener('touchcancel',()=>{start=undefined;},{passive:true});body.addEventListener('touchmove',event=>{if(event.touches.length!==1)start=undefined;},{passive:true});body.addEventListener('touchend',event=>{const t=event.changedTouches[0],begin=start;start=undefined;if(begin&&t&&begin.y-t.clientY>85&&Math.abs(begin.x-t.clientX)<40&&Date.now()-begin.time>150&&atEnd())advance();},{passive:true});}}else this.empty(footer,tr('已读至最后一章'));return;}
   if(this.plugin.data.profile==='writing')return;
   const next=body.createEl('details',{cls:'rw-preview-next'});next.createEl('summary',{text:tr('继续阅读：本范围的最近打开与收藏')});let loaded=false;
   next.addEventListener('toggle',()=>{if(next.open&&!loaded){loaded=true;const scope=this.plugin.project(this.page.workspace||'')?this.page.workspace!:file.parent?.path||'';this.scopedContinuations(next,scope,file.path);}});
  }catch(e){if(epoch===this.previewEpoch&&chapterCount)chapterCount.setText(tr('统计未完成'));if(epoch===this.previewEpoch)this.empty(preview,tr('预览未能加载；可点「打开」使用原生视图。'));console.error('[Research Workbench preview]',e);}
 }
 async filePreview(el:HTMLElement,file:TFile){
  const epoch=this.previewEpoch,component=this.addChild(new Component());this.previewComponent=component;
  const pane=el.createDiv('rw-preview-pane rw-file-preview'),header=pane.createDiv('rw-preview-header');header.createEl('h3',{text:this.plugin.label(file.path,file.parent?.path)});const actions=header.createDiv('rw-preview-actions');
  if(Platform.isMobile||!this.body.querySelector('.rw-directory-up'))iconButton(actions,tr('返回'),'arrow-left',()=>this.history.length?this.back():this.go(file.parent&&file.parent!==this.app.vault.getRoot()?{kind:'path',path:file.parent.path}:{kind:'home'}),'rw-preview-back');
  iconButton(actions,tr('在 Obsidian 中打开'),'pencil',()=>this.plugin.openPath(file.path),'rw-open-native');if(!Platform.isMobile){this.nativeFileButton(actions,file.path,'open');this.nativeFileButton(actions,file.path);}const favored=this.plugin.data.favorites.includes(file.path);iconButton(actions,tr(favored?'取消收藏':'收藏'),'star',()=>this.plugin.favorite(file.path),'rw-preview-favorite').setAttribute('aria-pressed',String(favored));
  if(Platform.isMobile){const ref=this.plugin.resolveEntry(file.path,file.parent?.path);iconButton(actions,tr('编辑入口显示信息'),ENTRY_INFO_ICON,()=>new EntryEditor(this.app,this.plugin,ref.scope,ref.target).open());if(file.parent)this.mobileTreeButton(header,file.parent);this.compactActions(header,actions);}const stage=pane.createDiv('rw-preview-stage'),body=stage.createDiv('rw-preview-scroll');this.scrollable(body,'preview:'+file.path);body.createEl('p',{text:`${file.extension.toUpperCase()} · ${file.stat.size??0} ${tr('字节')} · ${file.path}`,cls:'rw-muted rw-file-info'});
  const kind=previewKind(file.extension);
  if(kind==='pdf'){
   body.createEl('p',{text:tr('下方复用 Obsidian PDF 嵌入。若当前版本未显示，可用上方原生打开；原文件不会被转换。'),cls:'rw-muted'});
   const preview=body.createDiv('rw-file-embed markdown-rendered');
   try{const link=this.app.fileManager.generateMarkdownLink(file,file.path);await MarkdownRenderer.render(this.app,'!'+link,preview,file.path,component);if(epoch!==this.previewEpoch)return;}
   catch(e){if(epoch===this.previewEpoch)preview.createEl('p',{text:tr('当前环境未能嵌入 PDF，请使用原生打开。')});console.error('[Workbench PDF]',e);}
  }else body.createEl('p',{text:tr(kind==='office'?OFFICE_FALLBACK:'当前格式仅展示文件信息，可使用原生视图或系统定位。')});
  if(epoch!==this.previewEpoch)return;
  this.plugin.remember(file.parent?.path||'',file.path);if(cardFile(file.extension)&&this.lastPreviewPath!==file.path){this.lastPreviewPath=file.path;this.plugin.track(file.path);}
 }
 metadata(el:HTMLElement,n:Note,keys:string[],folderPath?:string){
  const dl=el.createEl('dl',{cls:'rw-meta'}),dates=folderPath?this.plugin.overviewDates(folderPath,n):undefined;
  for(const k of keys){if(k==='created_at'&&keys.includes('created')||k==='updated_at'&&keys.includes('updated'))continue;
   const v=k==='tags'?n.tags.join(' · '):k==='project'&&folderPath?folderPath.split('/').pop():k==='created'&&dates?dates.created:k==='updated'&&dates?dates.modified:value(n.meta[k]);
   if(v){dl.createEl('dt',{text:tr(overviewLabels[k]||k),attr:{title:k}});dl.createEl('dd',{text:v});}
  }
 }
 noteList(el:HTMLElement,notes:Note[]){
  if(!notes.length){this.empty(el,tr('此处没有符合条件的 Markdown 笔记。'));return;}
  const sort=el.createEl('select',{attr:{'aria-label':tr('笔记排序')}});for(const [v,l] of [['name','按名称'],['updated','按元数据更新时间']])sort.createEl('option',{value:v,text:tr(l)});sort.value=this.sort;sort.onchange=()=>{this.sort=sort.value;Platform.isMobile?this.render():this.renderBody();};
  const ordered=[...notes].sort(this.sort==='updated'?(a,b)=>value(b.meta.updated||b.meta.updated_at).localeCompare(value(a.meta.updated||a.meta.updated_at))||compare(a,b):compare);
  const list=el.createDiv('rw-notes');let shown=0;const more=el.createDiv();
  const append=()=>{for(const n of ordered.slice(shown,shown+80)){const card=list.createEl('article',{cls:'rw-note'});this.pathRow(card,n.path);card.createDiv({text:[value(n.meta.type),value(n.meta.status),value(n.meta.updated||n.meta.updated_at),...n.tags.map(t=>'#'+t)].filter(Boolean).join(' · '),cls:'rw-muted'});if(n.meta.summary)card.createEl('p',{text:value(n.meta.summary),cls:'rw-summary'});const journal=value(n.meta.journal||n.meta.publicationTitle||n.meta.source);const year=value(n.meta.year);if(journal||year)card.createDiv({text:[journal,year,value(n.meta.relevance)].filter(Boolean).join(' · '),cls:'rw-muted'});if(this.page.kind==='search')card.createDiv({text:n.path,cls:'rw-path'});}shown+=80;more.empty();if(shown<ordered.length)button(more,formatUI('显示更多（还剩 {count} 篇）',{count:ordered.length-shown}),append);};append();
 }
}

class DisplayOrderModal extends Modal {
 constructor(app:App,private plugin:ResearchWorkbench,private pageScope:string){super(app);}
 onOpen(){this.plugin.modalOpened(this);this.render();}
 render(focusKey?:string,focusDelta?:number){const el=this.contentEl;el.empty();el.addClass('rw-order-modal');el.createEl('h2',{text:tr('调整本页显示顺序')});el.createEl('p',{text:tr('仅改变本页卡片、列表和文稿清单的显示顺序，不移动或重命名文件。筛选和隐藏入口保留原顺序。')});
  const pref=this.plugin.preference(this.pageScope),items=browseItems(this.plugin.entrances(this.pageScope,true),{sort:'custom',order:pref.order},this.plugin.data.profile==='writing'?manuscriptCompare:undefined);
  for(const folder of [true,false]){const group=items.filter(x=>x.folder===folder);if(!group.length)continue;el.createEl('h3',{text:folder?tr('文件夹'):tr('文稿')});for(const [i,item] of group.entries()){
   const row=el.createDiv('rw-order-row');row.dataset.orderKey=item.key;row.createEl('span',{text:item.name,attr:{title:item.path}});
   for(const delta of [-1,1] as const){const b=button(row,delta===-1?'↑':'↓',async()=>{await this.plugin.setDisplayOrder(this.pageScope,item.key,delta);this.render(item.key,delta);});b.disabled=delta===-1?i===0:i===group.length-1;b.dataset.delta=String(delta);b.setAttribute('aria-label',tr(delta===-1?'上移':'下移')+' '+item.name);if(item.key===focusKey&&delta===focusDelta)window.setTimeout(()=>{if(b.isConnected&&!b.disabled)b.focus({preventScroll:true});},0);}
  }}
  button(el,tr('完成'),()=>this.close());
 }
 onClose(){this.plugin.modalClosed(this);this.contentEl.empty();}
}

class OverviewEditor extends Modal {
 private closed=false;
 constructor(app:App,private plugin:ResearchWorkbench,private path:string){super(app);}
 async onOpen(){
  this.plugin.modalOpened(this);const el=this.contentEl;el.addClass('rw-overview-editor');
  const profile=this.plugin.data.profile,root=this.plugin.root(this.path),file=root&&this.app.vault.getAbstractFileByPath(root.path);
  el.createEl('h2',{text:tr(root?'编辑概览':'创建概览')});
  el.createEl('p',{text:root?.path||this.path,cls:'rw-muted rw-overview-path'});
  const error=el.createEl('p',{cls:'rw-rename-error',attr:{role:'status'}});
  try{
   const original:OverviewFields=root?{...(file instanceof TFile?this.app.metadataCache.getFileCache(file)?.frontmatter:root.meta)}:overviewDefaults(this.path.split('/').pop()||'',profile,new Date().toLocaleDateString('sv-SE'));
   const legacy=profile==='writing'&&file instanceof TFile?workSummary(original,await this.app.vault.cachedRead(file)):'';
   if(this.closed)return;
   const folder=this.app.vault.getAbstractFileByPath(this.path);if(!(folder instanceof TFolder))throw Error(tr('当前目录不是可用项目'));
   const dates=this.plugin.overviewDates(this.path,root,original),shared=!!root&&this.plugin.overviewShared(this.path,root.path);
   const fields=el.createDiv('rw-overview-fields'),inputs=new Map<string,{read:()=>string;initial:string;list:boolean}>();
   const keys=Object.keys(overviewLabels).filter(key=>{
    if(key==='writing_kind')return profile==='writing';
    if(key==='created_at'||key==='updated_at')return Object.prototype.hasOwnProperty.call(original,key)&&!Object.prototype.hasOwnProperty.call(original,key.replace('_at',''));
    if(key==='created'||key==='updated')return Object.prototype.hasOwnProperty.call(original,key)||!Object.prototype.hasOwnProperty.call(original,key+'_at');
    if(key==='owner'||key==='source')return Object.prototype.hasOwnProperty.call(original,key);
    return true;
   });
   for(const key of keys){
    const row=fields.createDiv('rw-overview-field'),label=row.createDiv('rw-overview-label');label.createEl('span',{text:tr(overviewLabels[key])});
    const raw=original[key],initial=key==='summary'&&legacy&&!overviewText(raw)?.trim()?legacy:overviewText(raw),list=Array.isArray(raw)||key==='tags'||key==='related';
    if(key==='project'){
     const name=row.createEl('input',{value:folder.name,attr:{readonly:'true','aria-label':tr(overviewLabels[key])}});name.dataset.overviewKey=key;
     iconButton(label,tr('重命名真实文件夹'),REAL_RENAME_ICON,()=>{this.close();new RealRenameModal(this.app,this.plugin,folder).open();});
     if(shared)row.createEl('small',{text:tr('多个项目关联同一概览；保留共享文档的名称及日期属性。')});
     continue;
    }
    if(key==='updated'||key==='updated_at'){const value=row.createEl('input',{value:dates.modified,attr:{readonly:'true','aria-label':tr(overviewLabels[key])}});value.dataset.overviewKey=key;continue;}
    if(initial===undefined){row.createEl('small',{text:tr('请在完整文档中编辑此属性。')});continue;}
    if(key==='tags'){const detail=label.createEl('details',{cls:'rw-overview-help'});setIcon(detail.createEl('summary',{attr:{'aria-label':tr('标签填写说明')}}),'info');detail.createEl('p',{text:tr('每行输入一个标签。')});}
    const choiceList=key==='status'?['active','paused','completed','archived','deprecated']:key==='domain'?['research','education','writing','general',...this.plugin.notes.flatMap(n=>strings(n.meta.domain))]:[];
    const hasChoices=choiceList.length>0&&!list;
    const control=hasChoices||key==='writing_kind'&&(!initial||['long','short-collection'].includes(initial))?row.createEl('select'):key==='summary'||list?row.createEl('textarea'):row.createEl('input');
    control.setAttribute('aria-label',tr(overviewLabels[key]));control.dataset.overviewKey=key;
    let read=()=>control.value;
    if(hasChoices){
     const selected=new Set(['',...choiceList,initial]);for(const option of selected)control.createEl('option',{text:option?tr(({active:'进行中',paused:'暂停',completed:'已完成',archived:'归档',deprecated:'已弃用',research:'科研',education:'教育',writing:'写作',general:'通用'} as Record<string,string>)[option]||option):tr('未标注'),value:option});
     let customKey='__folio_custom__';while(selected.has(customKey))customKey+='_';control.createEl('option',{text:tr('自定义…'),value:customKey});
     const custom=row.createEl('input',{attr:{'aria-label':tr('自定义属性值')}});custom.hidden=true;control.addEventListener('change',()=>{custom.hidden=control.value!==customKey;if(!custom.hidden)custom.focus();});
     read=()=>control.value===customKey?custom.value.trim():control.value;
    }else if(control.tagName==='SELECT'){control.createEl('option',{text:tr('长篇作品'),value:'long'});control.createEl('option',{text:tr('短篇合集'),value:'short-collection'});}
    control.value=key==='created'||key==='created_at'?initial||dates.created:initial;
    if(key==='related')iconButton(label,tr('添加相关文档'),'plus',()=>new MarkdownSourcePicker(this.app,this.plugin,path=>{
     const target=this.app.vault.getAbstractFileByPath(path);if(!(target instanceof TFile))return;
     const link=this.app.fileManager.generateMarkdownLink(target,root?.path||this.path+'/00_Project Root.md');
     const lines=control.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);if(!lines.includes(link))control.value=[...lines,link].join('\n');
    },'选择相关文档').open());
    inputs.set(key,{read,initial,list});
   }
   el.createEl('p',{text:tr('仅保存已编辑的属性；正文、其他属性和自动统计保留。'),cls:'rw-muted'});
   const actions=el.createDiv('rw-overview-actions');
   if(root)button(actions,tr('打开完整文档'),()=>{this.close();void this.plugin.openPath(root.path);});
   button(actions,tr('取消'),()=>this.close());
   const save=button(actions,tr('保存'),async()=>{
    save.disabled=true;
    try{
     const changes:Record<string,OverviewValue>={};
     for(const [key,{read,initial,list}] of inputs){const next=read();if(next!==initial||key==='summary'&&!!legacy&&!overviewText(original.summary)?.trim())changes[key]=list?next.split(/\r?\n/).map(s=>s.trim()).filter(Boolean):next;}
     await this.plugin.saveOverview(this.path,profile,root?.path,original,changes);this.close();
    }catch(e){error.textContent=uiError(e);save.disabled=false;}
   });
  }catch(e){error.textContent=uiError(e);}
 }
 onClose(){this.closed=true;this.plugin.modalClosed(this);this.contentEl.empty();}
}

class CreateItemModal extends Modal {
 private folderPath:string;private name:string;
 constructor(app:App,private plugin:ResearchWorkbench,parent:string,private directory:boolean,private asWork=false){super(app);this.folderPath=parent==='/'?'':parent;let i=0;do{this.name=tr(directory?'新建文件夹':'未命名')+(i?' '+i:'')+(directory?'':'.md');i++;}while(plugin.app.vault.getAbstractFileByPath(createTarget(this.folderPath,this.name,directory)));}
 onOpen(){this.plugin.modalOpened(this);const el=this.contentEl;el.createEl('h2',{text:this.directory?tr('新建真实文件夹'):tr('新建 Markdown 文稿')});const path=el.createEl('p',{cls:'rw-create-path'}),position=el.createEl('p',{cls:'rw-create-position rw-muted',attr:{role:'status'}}),error=el.createEl('p',{cls:'rw-rename-error',attr:{role:'status'}}),update=()=>{position.textContent=this.folderPath||tr('库根目录');try{path.textContent=tr('最终路径：')+createTarget(this.folderPath,this.name,this.directory);error.textContent='';}catch(e){path.textContent=tr('位置：')+(this.folderPath||tr('库根目录'));error.textContent=uiError(e);}};
  new Setting(el).setName(tr('名称')).addText(t=>{t.inputEl.setAttribute('aria-label',tr('新建名称'));t.setValue(this.name).onChange(v=>{this.name=v;update();});});
  new Setting(el).setName(tr('本次创建位置')).setDesc(tr('临时选择只用于本次，下一次重新按当前目录计算。')).addButton(b=>b.setButtonText(tr('选择文件夹')).onClick(()=>new LocationPicker(this.app,this.plugin,p=>{this.folderPath=p;update();},true).open())).addButton(b=>b.setButtonText(tr('库根目录')).onClick(()=>{this.folderPath='';update();}));
  el.append(position);
  let special=this.asWork,kind:WritingKind='long';const profile=this.plugin.data.profile;
  if(this.directory&&profile!=='generic'){const controls=el.createDiv();new Setting(controls).setName(tr(profile==='writing'?'创建为作品':'创建为项目')).addToggle(t=>t.setValue(special).onChange(v=>{special=v;if(types)types.hidden=!v;}));const types=profile==='writing'?controls.createDiv():undefined;if(types){types.hidden=!special;new Setting(types).setName(tr('作品类型')).addDropdown(d=>d.addOptions({long:tr('长篇作品'),'short-collection':tr('短篇合集')}).setValue(kind).onChange(v=>kind=v as WritingKind));}}
  new Setting(el).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>this.close())).addButton(b=>b.setButtonText(tr('确认创建')).setCta().onClick(async()=>{b.setDisabled(true);try{const next=await this.plugin.createItem(this.folderPath,this.name,this.directory,special?(profile==='writing'?kind:'project'):undefined);this.close();if(this.directory)await this.plugin.open({kind:'path',path:next});else await this.plugin.openPath(next);}catch(e){error.textContent=uiError(e);b.setDisabled(false);}}));update();
 }
 onClose(){this.plugin.modalClosed(this);this.contentEl.empty();}
}
class DeleteItemModal extends Modal {
 private ticket?:DeleteTicket;
 constructor(app:App,private plugin:ResearchWorkbench,private file:TFile|TFolder){super(app);}
 onOpen(){this.plugin.modalOpened(this);const el=this.contentEl;el.createEl('h2',{text:tr(this.file instanceof TFolder?'删除真实文件夹':'删除真实文件')});const error=el.createEl('p',{cls:'rw-rename-error',attr:{role:'status'}});
  try{this.ticket=this.plugin.deletionTicket(this.file.path);}catch(e){error.textContent=uiError(e);button(el,tr('关闭'),()=>this.close());return;}
  el.createEl('p',{text:tr('真实名称：')+this.file.name});el.createEl('p',{text:tr('真实路径：')+this.ticket.path,cls:'rw-path'});
  el.createEl('p',{text:this.file instanceof TFolder?formatUI('将连同全部内容移入当前 Vault 的 .trash（当前索引 {count} 个子项，可能另有未索引文件）。',{count:this.ticket.count}):tr('将移入当前 Vault 的 .trash，可从回收目录恢复。')});el.createEl('p',{text:tr('此操作会删除真实对象，与移除/隐藏工作台入口不同。不会永久删除。')});
  new Setting(el).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>this.close())).addButton(b=>b.setButtonText(tr('确认移入回收站')).onClick(async()=>{b.setDisabled(true);try{await this.plugin.trashConfirmed(this.ticket!);this.close();}catch(e){error.textContent=uiError(e);b.setDisabled(false);}}));
 }
 onClose(){this.plugin.modalClosed(this);this.contentEl.empty();}
}
class ContextView extends ItemView {
 constructor(leaf:WorkspaceLeaf,public plugin:ResearchWorkbench){super(leaf);}
 getViewType(){return NAV;}getDisplayText(){return tr('工作台导航');}getIcon(){return 'panels-top-left';}
 async onOpen(){this.render();}
 render(){const el=this.contentEl;el.empty();el.addClass('rw-context');this.plugin.navigation(el,p=>this.plugin.open(p));}
}

class HelpModal extends Modal {
 constructor(app:App,private plugin:ResearchWorkbench){super(app);}
 onOpen(){this.plugin.modalOpened(this);const el=this.contentEl;el.addClass('rw-help');el.createEl('h2',{text:tr('Obsidian 工作台 · 使用说明')});el.createEl('p',{text:formatUI('当前安装版本：{version} · 作者：阿尘与顾衡',{version:this.plugin.manifest.version})});
  for(const [heading,text] of (englishUI()?EN_HELP_GUIDE:HELP_GUIDE)){el.createEl('h3',{text:heading});el.createEl('p',{text});}
  button(el,tr('关闭'),()=>this.close());
 }
 onClose(){this.plugin.modalClosed(this);this.contentEl.empty();}
}

class QuickAccessModal extends Modal {
 private query='';private field?:'tags'|'domain';private results!:HTMLElement;private timer?:number;private shown=80;
 constructor(app:App,private plugin:ResearchWorkbench,private kind:QuickKind,private scopePath='',query=''){super(app);this.query=query;}
 onOpen(){this.plugin.modalOpened(this);const el=this.contentEl;el.addClass('rw-quick-modal');el.createEl('h2',{text:tr(QUICK_ITEMS.find(q=>q.kind===this.kind)!.label)});
  if(this.scopePath)el.createEl('p',{text:tr('范围：')+this.plugin.label(this.scopePath),cls:'rw-muted',attr:{title:this.scopePath}});
  else button(el,tr('在完整页面打开'),()=>{const page:Page=this.field?{kind:'search',query:this.query,field:this.field}:{kind:this.kind,...(this.kind==='search'?{query:this.query}:{})};this.close();void this.plugin.open(page);},'rw-link').title=tr('主动切换工作台到完整页面');
  button(el,tr('关闭'),()=>this.close(),'rw-quick-close');const input=el.createEl('input',{type:'search',attr:{'aria-label':tr('查找快速访问')},placeholder:tr('名称、摘要、标签…')});
  input.value=this.query;input.addEventListener('input',()=>{this.query=input.value;this.field=undefined;this.shown=80;window.clearTimeout(this.timer);this.timer=window.setTimeout(()=>this.renderResults(),120);});
  this.results=el.createDiv('rw-quick-results');this.renderResults();input.focus();
 }
 private choose(path:string){
  const f=this.app.vault.getAbstractFileByPath(path);if(!f||!this.plugin.isAllowed(path)){new Notice(tr('目标已不存在或被排除。'));return;}
  this.close();if(f instanceof TFile&&!cardFile(f.extension))void this.plugin.openPath(path);else void this.plugin.open({kind:'path',path});
 }
 private row(path:string,at?:number){const row=this.results.createDiv('rw-path-row');row.dataset.path=path;
  const favorite=this.plugin.data.favorites.includes(path),star=button(row,'',async()=>{await this.plugin.favorite(path);this.renderResults();},'rw-star');setIcon(star,'star');star.setAttribute('aria-label',(favorite?tr('取消收藏 '):tr('收藏 '))+this.plugin.label(path));star.setAttribute('aria-pressed',String(favorite));
  const text=row.createDiv('rw-row-text');button(text,this.plugin.label(path),()=>this.choose(path),'rw-link').title=path;
  if(at)text.createEl('p',{text:tr('最近打开：')+new Date(at).toLocaleString(),cls:'rw-muted'});
  const file=this.app.vault.getAbstractFileByPath(path);if(file instanceof TFile&&file.extension.toLowerCase()==='md')iconButton(row,tr('在原生编辑器编辑'),'pencil',()=>{this.close();return this.plugin.openPath(path);},'rw-row-native-edit');
 }
 private renderResults(){
  this.results.empty();const visible=(p:string)=>inScope(p,this.scopePath)&&this.plugin.isAllowed(p)&&!!this.app.vault.getAbstractFileByPath(p);
  if((this.kind==='tags'||this.kind==='domains')&&!this.field&&!this.query){const counts=new Map<string,number>();
   for(const n of this.plugin.notes.filter(n=>visible(n.path)))for(const s of new Set(this.kind==='tags'?n.tags:strings(n.meta.domain)))counts.set(s,(counts.get(s)||0)+1);
   for(const [name,count] of [...counts].sort((a,b)=>b[1]-a[1]))button(this.results,`${name} (${count})`,()=>{this.query=name;this.field=this.kind==='tags'?'tags':'domain';this.shown=80;this.renderResults();},'rw-link');
   if(!counts.size)this.results.createEl('p',{text:tr('当前范围暂无可分类元数据。'),cls:'rw-empty'});return;
  }
  let paths=this.kind==='recent'?this.plugin.data.recent.map(v=>v.path):this.kind==='favorites'?this.plugin.data.favorites:this.plugin.notes.map(n=>n.path);
  if(this.kind==='search'&&!this.field)paths=this.app.vault.getAllLoadedFiles().filter((f):f is TFile=>f instanceof TFile&&cardFile(f.extension)).map(f=>f.path);
  if(this.kind==='search'&&!this.field&&this.query.trim())paths=[...this.app.vault.getAllLoadedFiles().filter(f=>f instanceof TFolder&&visible(f.path)&&[f.path,this.plugin.label(f.path)].some(text=>text.toLocaleLowerCase().includes(this.query.toLocaleLowerCase()))).map(f=>f.path),...paths];
  paths=paths.filter(p=>{if(!visible(p))return false;const note=this.plugin.note(p);return this.field==='tags'?!!note?.tags.includes(this.query):this.field==='domain'?!!note&&strings(note.meta.domain).includes(this.query):!this.query||(note?matches(note,this.query):[p,this.plugin.label(p)].some(text=>text.toLocaleLowerCase().includes(this.query.toLocaleLowerCase())));});
  this.results.createEl('p',{text:`${paths.length} ${tr('项')}`,cls:'rw-muted'});if(!paths.length)this.results.createEl('p',{text:tr('当前范围暂无匹配内容。'),cls:'rw-empty'});
  for(const p of paths.slice(0,this.shown))this.row(p,this.kind==='recent'?this.plugin.data.recent.find(v=>v.path===p)?.at:undefined);
  if(paths.length>this.shown)button(this.results,formatUI('显示更多（剩余 {count} 项）',{count:paths.length-this.shown}),()=>{this.shown+=80;this.renderResults();});
 }
 onClose(){this.plugin.modalClosed(this);window.clearTimeout(this.timer);this.contentEl.empty();}
}

class DomainToolsModal extends Modal {
 private epoch=0;private folderScope='';private previewComponent?:Component;private selectedTimetable?:string;private samplePath?:string;
 constructor(app:App,private plugin:ResearchWorkbench,private kind:'tasks'|'timeline'|'timetable'){super(app);}
 onOpen(){this.plugin.modalOpened(this);this.folderScope=this.plugin.contextPath;void this.render();}
 private source(el:HTMLElement,path:string,label:string){const b=button(el,label,()=>{this.close();void this.plugin.open({kind:'path',path});},'rw-link');b.title=path;b.dataset.path=path;}
 private renderTimetable(el:HTMLElement,meta:Record<string,unknown>){
  const {days,rows}=timetableGrid(meta,englishUI());
  if(!days.length||!rows.length){el.createEl('p',{text:tr('请在课表文稿中配置可见星期和节次。'),cls:'rw-muted'});return;}
  const frame=el.createDiv('rw-tool-timetable-preview rw-timetable-grid');
  frame.setAttribute('tabindex','0');frame.setAttribute('role','region');frame.setAttribute('aria-label',tr('周课表'));
  const table=frame.createEl('table');
  const headings=table.createEl('thead').createEl('tr');
  headings.createEl('th',{text:tr('节次'),attr:{scope:'col'}});
  for(const day of days)headings.createEl('th',{text:tr(day.label),attr:{scope:'col'}});
  const body=table.createEl('tbody');
  for(const row of rows){
   const line=body.createEl('tr');
   if(row.period===1)line.addClass('rw-timetable-block');
   const heading=line.createEl('th',{text:row.block+' '+row.period,attr:{scope:'row'}});
   if(row.time)heading.createEl('small',{text:row.time});
   for(const lessons of row.cells){
    const cell=line.createEl('td');
    for(const lesson of lessons){
     const course=cell.createDiv('rw-timetable-course');
     course.createEl('strong',{text:lesson.name});
     if(lesson.detail)course.createEl('small',{text:lesson.detail});
    }
   }
  }
 }
 private timetableDays(el:HTMLElement,file:TFile,meta:Record<string,unknown>){
  const days=el.createEl('fieldset',{cls:'rw-timetable-days'});
  days.createEl('legend',{text:tr('显示星期')});
  const grid=el.createDiv();
  const selected=new Set(timetableGrid(meta).days.map(day=>day.day));
  const inputs=WEEKDAYS.map((name,index)=>{
   const label=days.createEl('label');
   const input=label.createEl('input',{type:'checkbox'});
   label.appendText(tr(name));
   input.checked=selected.has(index+1);
   return input;
  });
  this.renderTimetable(grid,meta);
  for(const input of inputs)input.onchange=async()=>{
   const next=inputs.flatMap((control,index)=>control.checked?[index+1]:[]);
   if(!next.length){input.checked=true;new Notice(tr('至少显示一天。'));return;}
   days.disabled=true;
   try{
    await this.app.fileManager.processFrontMatter(file,frontmatter=>{
     if(!under(file.path,TIMETABLE_ROOT)||frontmatter.type!==TIMETABLE_TYPE)throw Error(tr('课表已移动或类型已变更'));
     frontmatter.days=next;
    });
    grid.empty();this.renderTimetable(grid,{...meta,days:next});
    selected.clear();for(const day of next)selected.add(day);
   }catch(e){
    for(const [index,control] of inputs.entries())control.checked=selected.has(index+1);
    new Notice(tr('未能保存可见星期：')+String(e));
   }finally{days.disabled=false;}
  };
 }
 private async render(){
  const epoch=++this.epoch,el=this.contentEl;this.previewComponent?.unload();this.previewComponent=undefined;el.empty();el.addClass('rw-domain-tools');
  const heading=el.createDiv('rw-domain-heading');
  heading.createEl('h2',{text:tr({tasks:'待办事项',timeline:'时间计划',timetable:'课程表'}[this.kind])});
  if(this.kind==='timetable'){
   const path=this.selectedTimetable??this.plugin.data.timetablePath;
   const file=typeof path==='string'?this.app.vault.getAbstractFileByPath(path):null;
   const structured=this.app.vault.getMarkdownFiles().filter(f=>under(f.path,TIMETABLE_ROOT)&&this.plugin.isAllowed(f.path)&&this.app.metadataCache.getFileCache(f)?.frontmatter?.type===TIMETABLE_TYPE).sort(compare);
   const controls=el.createDiv('rw-tool-scope');
   if(structured.length){
    const picker=controls.createEl('select',{attr:{'aria-label':tr('切换课表')}});
    picker.createEl('option',{value:'',text:tr('选择课表')});
    if(file instanceof TFile&&!structured.includes(file))picker.createEl('option',{value:file.path,text:file.basename});
    for(const item of structured)picker.createEl('option',{value:item.path,text:item.basename});
    picker.value=path||'';
    picker.onchange=()=>{if(picker.value){this.selectedTimetable=picker.value;void this.render();}};
   }
   if(file instanceof TFile&&file.path!==this.plugin.data.timetablePath)button(controls,tr('设为默认课表'),async()=>{this.plugin.data.timetablePath=file.path;await this.plugin.save();void this.render();});
   const editor=el.createDiv('rw-timetable-editor');
   const prepareCreate=(reviewed?:string,example=false)=>{
    editor.empty();
    if(reviewed!==undefined){
     const imported=legacyTimetable(reviewed);
     if(!imported)return;
     editor.createEl('p',{text:formatUI('识别到 {count} 条课程。请核对预览后保存为独立课表。',{count:imported.courses.length})});
     this.renderTimetable(editor,imported);
    }
    if(example)this.renderTimetable(editor,{days:[1,2,3,4,5],blocks:[{name:'AM',periods:3,times:['08:00','09:00','10:00']}],courses:[{day:1,block:1,start:1,length:2,name:tr('示例课程 A')},{day:3,block:1,start:2,length:1,name:tr('示例课程 B')}]});
    const form=editor.createDiv('rw-tool-scope'),input=form.createEl('input',{attr:{'aria-label':tr('课表名称'),placeholder:tr('课表名称')}});
    if(reviewed!==undefined&&file instanceof TFile)input.value=file.basename+tr('（工作台）');
    const create=button(form,reviewed===undefined?tr('创建并编辑'):tr('确认导入'),async()=>{
     create.disabled=true;
     try{
      const created=await this.plugin.createTimetable(input.value,file instanceof TFile?file.path:undefined,reviewed,example);
      if(example){this.samplePath=created;this.selectedTimetable=created;this.plugin.data.timetablePath=created;await this.plugin.save();await this.render();}else{this.close();await this.plugin.openPath(created);}
     }catch(e){new Notice(uiError(e));create.disabled=false;}
    });
    button(form,tr('取消'),()=>editor.empty());
    input.focus();
   };
   button(controls,tr('新建结构化课表'),()=>prepareCreate());button(controls,tr('新建示例课表'),()=>prepareCreate(undefined,true));
   if(file instanceof TFile&&file.extension==='md'&&this.plugin.isAllowed(file.path)){
    this.source(el,file.path,tr('在工作台查看 ')+this.plugin.label(file.path));withLeadingIcon(button(el,tr('在原生编辑器编辑'),()=>{this.close();void this.plugin.openPath(file.path);}), 'pencil');
    const meta=this.app.metadataCache.getFileCache(file)?.frontmatter;
    if(meta?.type===TIMETABLE_TYPE&&under(file.path,TIMETABLE_ROOT))this.timetableDays(el,file,meta);
    else if(meta?.type===TIMETABLE_TYPE)this.renderTimetable(el,meta);
    else if(file.path===this.samplePath&&!meta)this.renderTimetable(el,{days:[1,2,3,4,5],blocks:[{name:'AM',periods:3,times:['08:00','09:00','10:00']}],courses:[{day:1,block:1,start:1,length:2,name:tr('示例课程 A')},{day:3,block:1,start:2,length:1,name:tr('示例课程 B')}]});
    else if(file.stat.size<=1024*1024){
     const preview=el.createDiv('rw-tool-timetable-preview markdown-rendered'),component=new Component();this.previewComponent=component;component.load();
     try{const raw=await this.app.vault.cachedRead(file);if(epoch!==this.epoch)return;
      if(legacyTimetable(raw))button(controls,tr('预览并导入旧课表'),()=>prepareCreate(raw));
      await MarkdownRenderer.render(this.app,raw,preview,file.path,component);if(epoch!==this.epoch)return;preview.querySelectorAll('input,textarea,select').forEach(e=>(e as HTMLInputElement).disabled=true);}
     catch{if(epoch===this.epoch)preview.textContent=tr('预览暂不可用，请在工作台或原生视图查看。');}
    }else el.createEl('p',{text:tr('文稿超过1MB，请在工作台或原生视图查看。'),cls:'rw-muted'});
   }else el.createEl('p',{text:typeof path==='string'?tr('关联课程表已不可用，请重新选择。'):tr('尚未关联课程表。'),cls:'rw-muted'});
   button(el,tr('选择课程表文稿'),()=>new MarkdownSourcePicker(this.app,this.plugin,async path=>{this.plugin.data.timetablePath=path;this.selectedTimetable=path;await this.plugin.save();void this.render();}).open());
  }else{
   el.createEl('p',{text:tr(this.kind==='tasks'?'只读汇集原 Markdown 中未完成的复选任务；在原生文稿维护，不改写任务或创建数据库。':'只显示原 YAML 明示的 due / deadline / start_date / end_date 日期，不推测进度。')});
   const example=el.createEl('details',{cls:'rw-tool-example'});example.createEl('summary',{text:tr('查看使用示例')});const template=this.kind==='tasks'?'- [ ] '+tr('待办示例')+'\n- [x] '+tr('已完成示例'):'---\ndue: 2027-01-12\ndeadline: 2027-01-16\nstart_date: 2027-01-05\nend_date: 2027-01-18\n---';
   example.createEl('pre').createEl('code',{text:template});button(example,tr('复制模板'),()=>window.navigator.clipboard.writeText(template));example.createEl('p',{text:tr(this.kind==='tasks'?'预览：仅未完成任务进入待办列表。':'预览：开始、到期、截止和结束日期分别列入时间计划。')});
   const sampleRows=example.createDiv('rw-tool-example-results');
   if(this.kind==='tasks'){for(const task of openTasks('example.md',template))sampleRows.createEl('p',{text:task.text+' · L'+task.line});}
   else{const fields={due:'2027-01-12',deadline:'2027-01-16',start_date:'2027-01-05',end_date:'2027-01-18'};for(const row of explicitDates([{path:'example.md',name:'Example',meta:fields,tags:[]}]))sampleRows.createEl('p',{text:row.date+' · '+row.field});}
   const controls=el.createDiv('rw-tool-scope');controls.createEl('small',{text:tr('范围：')+(this.folderScope||tr('全库')),cls:'rw-muted'});
   button(controls,tr('选择范围'),()=>new LocationPicker(this.app,this.plugin,path=>{this.folderScope=path;void this.render();},true).open());button(controls,tr('全库'),()=>{this.folderScope='';void this.render();});
   const notes=this.plugin.notes.filter(n=>!this.folderScope||under(n.path,this.folderScope));
   if(this.kind==='timeline'){
    const rows=explicitDates(notes);if(!rows.length)el.createEl('p',{text:tr('当前范围没有明确日期。'),cls:'rw-muted'});
    for(const row of rows.slice(0,300)){const line=el.createDiv('rw-tool-row');line.createEl('time',{text:row.date,attr:{datetime:row.date}});this.source(line,row.path,this.plugin.label(row.path));line.createEl('small',{text:row.field,cls:'rw-muted'});}if(rows.length>300)el.createEl('p',{text:tr('仅显示前300项，请缩小范围。'),cls:'rw-muted'});
   }else{
    const results=el.createDiv(),status=el.createEl('p',{text:tr('正在读取所选范围…'),cls:'rw-muted'});let count=0,skipped=0,scanned=0;
    for(const note of notes.slice(0,200)){
     if(epoch!==this.epoch)return;const f=this.app.vault.getAbstractFileByPath(note.path);if(!(f instanceof TFile)||f.stat.size>1024*1024){skipped++;continue;}
     try{const raw=await this.app.vault.cachedRead(f);if(epoch!==this.epoch)return;scanned++;for(const task of openTasks(note.path,raw)){if(count>=300)break;const row=results.createDiv('rw-tool-row');row.createEl('span',{text:task.text});this.source(row,note.path,`${this.plugin.label(note.path)} · L${task.line}`);count++;}}catch{skipped++;}
     if(count>=300)break;
    }
    if(epoch!==this.epoch)return;status.textContent=formatUI('已读 {scanned} 篇，{count} 项未完成；跳过 {skipped} 篇。',{scanned,count,skipped})+(notes.length>200||count>=300?' '+tr('本次限200篇/300项，请缩小范围查看其余。'):'');
   }
  }
  const footer=el.createDiv('rw-domain-footer');
  button(footer,tr('关闭'),()=>this.close(),'rw-button');
 }
 onClose(){this.epoch++;this.previewComponent?.unload();this.previewComponent=undefined;this.plugin.modalClosed(this);this.contentEl.empty();}
}
class MarkdownSourcePicker extends FuzzySuggestModal<TFile> {
 constructor(app:App,private plugin:ResearchWorkbench,private choose:(path:string)=>void,placeholder='选择已有 Markdown 课程表文稿'){super(app);this.setPlaceholder(tr(placeholder));}
 getItems(){return this.app.vault.getMarkdownFiles().filter(f=>this.plugin.isAllowed(f.path)).sort(compare);}
 getItemText(file:TFile){return file.path;}onChooseItem(file:TFile){this.choose(file.path);}
}
class WritingToolModal extends Modal {
 private epoch=0;
 constructor(app:App,private plugin:ResearchWorkbench,private kind:'ideas'|'works',private scopePath=''){super(app);}
 onOpen(){this.plugin.modalOpened(this);void this.render();}
 onClose(){this.epoch++;this.plugin.modalClosed(this);this.contentEl.empty();}
 private async render(){
  const epoch=++this.epoch,el=this.contentEl;el.empty();el.createEl('h2',{text:tr(this.kind==='ideas'?'灵感便签':'作品管理')});
  const error=el.createDiv({cls:'rw-muted',attr:{role:'status'}});
  if(this.kind==='works'){
   const toolbar=el.createDiv('rw-writing-manager-toolbar');button(toolbar,tr('创建作品'),()=>{this.close();new CreateItemModal(this.app,this.plugin,'',true,true).open();});button(toolbar,tr('选择已有作品目录'),()=>new LocationPicker(this.app,this.plugin,async path=>{if(!this.plugin.data.writingWorks.includes(path))await this.plugin.selectWritingWork(path);void this.render();},true).open());
   const search=el.createEl('input',{type:'search',placeholder:tr('搜索作品'),attr:{'aria-label':tr('搜索作品')}}),list=el.createDiv('rw-writing-manager-list');const works=this.plugin.writingWorks();
   const draw=()=>{list.empty();const filtered=works.filter(w=>(w.name+' '+w.path).toLocaleLowerCase().includes(search.value.toLocaleLowerCase()));if(!filtered.length)list.createEl('p',{text:tr('暂无作品'),cls:'rw-muted'});for(const work of filtered){const row=list.createDiv('rw-note');button(row,work.name,()=>{this.close();this.plugin.open({kind:'path',path:work.path});});row.createEl('small',{text:work.path});}};search.addEventListener('input',draw);draw();return;
  }
  const toolbar=el.createDiv('rw-writing-manager-toolbar');const create=el.createDiv('rw-idea-create');create.hidden=true;button(toolbar,tr('新建灵感'),()=>{create.hidden=!create.hidden;});button(toolbar,tr('登记已有灵感'),()=>new MarkdownSourcePicker(this.app,this.plugin,async path=>{await this.plugin.registerIdea(path,this.scopePath);void this.render();},'选择已有灵感文稿').open());let title='',text='',association=this.scopePath;
  new Setting(create).setName(tr('标题（可选）')).addText(t=>t.onChange(v=>title=v));
  new Setting(create).setName(tr('灵感正文')).addTextArea(t=>t.onChange(v=>text=v));
  const where=create.createDiv({text:association||tr('暂未归属')});
  button(create,tr('选择关联'),()=>new LocationPicker(this.app,this.plugin,path=>{association=path;where.setText(path);}).open());
  button(create,tr('取消关联'),()=>{association='';where.setText(tr('暂未归属'));});
  button(create,tr('保存灵感'),async()=>{try{await this.plugin.createIdea(text,association,title);if(epoch===this.epoch)await this.render();}catch(e){error.setText(String(e));}});
  if(this.scopePath)button(el,tr('查看全部灵感'),()=>{this.scopePath='';void this.render();});
  const ideas=await this.plugin.writingIdeas(this.scopePath);if(epoch!==this.epoch)return;
  const search=el.createEl('input',{type:'search',placeholder:tr('搜索灵感'),attr:{'aria-label':tr('搜索灵感')}}),filter=el.createEl('select',{attr:{'aria-label':tr('灵感归属')}});for(const [v,label] of [['all','全部'],['unassigned','暂未归属'],['assigned','已关联']])filter.createEl('option',{value:v,text:tr(label)});const list=el.createDiv('rw-writing-manager-list');const draw=()=>{list.empty();const visible=ideas.filter(i=>(filter.value==='all'||(filter.value==='assigned'?!!i.association:!i.association))&&[i.title,i.text,i.association].join(' ').toLowerCase().includes(search.value.toLowerCase()));if(!visible.length)list.createEl('p',{text:tr('暂无记录。'),cls:'rw-muted'});for(const idea of visible){const card=list.createDiv('rw-note rw-idea-card');const header=card.createDiv('rw-idea-header');const title=button(header,'',()=>{const open=content.hidden;content.hidden=!open;excerpt.hidden=open;title.setAttribute('aria-expanded',String(open));},'rw-idea-title');title.setAttribute('aria-expanded','false');const name=title.createEl('span',{text:idea.title||tr('无标题灵感'),cls:'rw-idea-name'});name.title=name.textContent||'';const association=title.createEl('small',{text:idea.association||tr('暂未归属'),cls:'rw-idea-association'});association.title=association.textContent||'';
   const actions=header.createDiv('rw-idea-actions');const operations=[{label:'原生编辑',icon:'pencil',run:()=>this.plugin.openPath(idea.path)},{label:'更改关联',icon:'link',run:()=>new LocationPicker(this.app,this.plugin,async path=>{await this.plugin.changeIdeaAssociation(idea.path,path);if(epoch===this.epoch)void this.render();}).open()},{label:'取消关联',icon:'unlink',run:async()=>{await this.plugin.changeIdeaAssociation(idea.path,'');if(epoch===this.epoch)await this.render();}}];
   if(Platform.isMobile){const more=iconButton(actions,tr('更多操作'),'ellipsis',()=>{const menu=workbenchMenu();for(const op of operations)menu.addItem(i=>i.setTitle(tr(op.label)).setIcon(op.icon).onClick(()=>void Promise.resolve(op.run()).catch(e=>new Notice(uiError(e)))));menu.showAtPosition({x:more.getBoundingClientRect().left,y:more.getBoundingClientRect().bottom});});}else for(const op of operations)iconButton(actions,tr(op.label),op.icon,op.run);
   const content=card.createEl('p',{text:idea.text,cls:'rw-idea-text'});content.hidden=true;const excerpt=card.createEl('p',{text:idea.text.length>140?idea.text.slice(0,140)+'…':idea.text,cls:'rw-muted rw-idea-excerpt'});}};search.addEventListener('input',draw);filter.addEventListener('change',draw);draw();
 }
}
class NavigationSettings extends Modal {
 private category='workbench';private nameDraft?:string;
 constructor(app:App,private plugin:ResearchWorkbench){super(app);}
 onOpen(){this.plugin.modalOpened(this);this.render();}
 private select(el:HTMLElement,label:string,choices:Record<string,string>,value:string,change:(v:string)=>unknown){const row=el.createDiv('rw-navigation-option');row.createEl('label',{text:tr(label)});const select=row.createEl('select',{attr:{'aria-label':tr(label)}});for(const [key,text] of Object.entries(choices))select.createEl('option',{value:key,text:tr(text)});select.value=value;select.onchange=()=>void change(select.value);return select;}
 private toggle(el:HTMLElement,label:string,shown:boolean,change:(v:boolean)=>unknown){const row=el.createEl('label',{cls:'rw-navigation-toggle'}),input=row.createEl('input',{type:'checkbox',attr:{'aria-label':label}});input.checked=shown;row.appendText(label);input.onchange=()=>void change(input.checked);}
 private order(el:HTMLElement,group:NavigationGroup){
  const order=this.plugin.data.navigation.orders[group],choices:Record<string,string>={'display-name':'按显示名称','real-name':'按真实名称',created:'创建日期',modified:'最后修改日期',...(group!=='other'?{custom:'自定义顺序'}:{})};
  this.select(el,'文件夹排序',choices,order.sort==='name'?'display-name':order.sort,async v=>{await this.plugin.setNavigationOrder(group,{sort:v as GroupOrder['sort']});this.render();});
  const direction=this.select(el,'排序方向',{asc:'升序',desc:'降序'},order.direction,v=>this.plugin.setNavigationOrder(group,{direction:v as GroupOrder['direction']}));direction.disabled=order.sort==='custom';
 }
 render(){const el=this.contentEl;el.empty();el.addClass('rw-navigation-settings');el.createEl('h2',{text:tr('导航设置')});el.createEl('p',{text:tr('仅修改当前库的显示与浏览配置；不会改动真实资料或目录。')});
  let name=this.nameDraft??this.plugin.data.workbenchName;new Setting(el).setName(tr('工作台主名称')).setDesc(tr('用于侧栏、顶部标签、面包屑与首页身份小字；首页大字按时段问候。')).addText(t=>{t.inputEl.setAttribute('aria-label',tr('工作台主名称'));t.setValue(name).onChange(v=>{name=v;this.nameDraft=v;});}).addButton(b=>b.setButtonText(tr('保存主名称')).onClick(async()=>{await this.plugin.setWorkbenchName(name);this.nameDraft=undefined;this.render();}));
  this.select(el,'启动方式',{restore:'恢复上次有效页面（兼容旧版）',home:'进入工作台首页'},this.plugin.data.startup,async v=>{this.plugin.data.startup=v as Data['startup'];await this.plugin.save();});
  if(!Platform.isMobile){this.select(el,'工作区布局',{stacked:'左侧上导航、下文件树；保留右侧工具',parallel:'左侧导航、右侧文件树'},this.plugin.data.layout.preset,async v=>{this.plugin.data.layout.preset=v as Data['layout']['preset'];await this.plugin.save();});button(el,tr('应用所选布局'),()=>this.plugin.desktopLayout().then(()=>this.render()));if((this.plugin.data as any).workspaceLayoutBackup)button(el,tr('恢复应用前布局'),()=>this.plugin.restoreDesktopLayout().then(()=>this.render()));}
  new Setting(el).setName(tr('工作台名称与简介')).addButton(b=>b.setButtonText(tr('编辑首页')).onClick(()=>new HomeEditor(this.app,this.plugin).open()));
  if(Platform.isMobile)this.select(el,'手机导航位置',{bottom:'底部横向',left:'左侧竖向'},this.plugin.data.mobileNavigation,async v=>{this.plugin.data.mobileNavigation=v==='left'?'left':'bottom';await this.plugin.save();this.plugin.renderAll();});
  const tabs=el.createDiv('rw-navigation-tabs');tabs.setAttribute('role','tablist');const sections=el.createDiv('rw-navigation-sections');
  const main=sections.createEl('section');main.dataset.category='workbench';main.createEl('h3',{text:tr('工作台')});
  for(const [group,label] of [['workbench','默认入口（上组）'],['pinned','自定义常驻（下组）']] as const){
   main.createEl('h4',{text:tr(label)});this.order(main,group);
   for(const {key,path,name,hidden,pinned,valid} of this.plugin.navigationGroups(true)[group]){
    const row=main.createDiv('rw-navigation-entry');this.toggle(row,(pinned?tr(valid?'常驻：':'关联不可用：'):'')+name,!hidden,async shown=>{await this.plugin.setEntry(NAV_SCOPE,key,{hidden:!shown});});
    row.createEl('small',{text:path,cls:'rw-muted'});
    button(row,tr('上移'),async()=>{await this.plugin.moveNavigation(key,-1,group);this.render();});button(row,tr('下移'),async()=>{await this.plugin.moveNavigation(key,1,group);this.render();});
    if(pinned)button(row,tr('取消常驻'),async()=>{await this.plugin.orderPinned(key,0);this.render();});
    button(row,tr('编辑显示信息'),()=>new EntryEditor(this.app,this.plugin,NAV_SCOPE,key,()=>this.render()).open());
   }
  }
  button(main,tr('添加常驻文件夹入口'),()=>new LocationPicker(this.app,this.plugin,path=>{void this.plugin.pinFolder(path).then(()=>this.render());},true).open());
  const toolSection=sections.createEl('section');toolSection.dataset.category='tools';toolSection.createEl('h3',{text:tr('工具')});
  for(const kind of [...this.plugin.data.tools,...TOOL_ITEMS.map(t=>t.kind).filter(k=>!this.plugin.data.tools.includes(k))]){
   const item=TOOL_ITEMS.find(t=>t.kind===kind)!;const row=toolSection.createDiv('rw-navigation-entry');
   this.toggle(row,tr(item.label),this.plugin.data.tools.includes(kind),async shown=>{this.plugin.data.tools=shown?[...this.plugin.data.tools,kind]:this.plugin.data.tools.filter(k=>k!==kind);await this.plugin.save();this.plugin.renderAll();this.render();});
   for(const delta of [-1,1]){const at=this.plugin.data.tools.indexOf(kind),next=at+delta;if(at<0||next<0||next>=this.plugin.data.tools.length)continue;button(row,tr(delta<0?'上移':'下移'),async()=>{const order=this.plugin.data.tools;[order[at],order[next]]=[order[next],order[at]];await this.plugin.save();this.plugin.renderAll();this.render();});}
  }
  const quick=sections.createEl('section');quick.dataset.category='quick';quick.createEl('h3',{text:tr('快速访问')});quick.createEl('p',{text:tr('内置项只隐藏/恢复；查阅弹窗关闭后继续原页面。'),cls:'rw-muted'});
  for(const item of QUICK_ITEMS)if(item.kind!=='search'&&(item.kind!=='domains'||this.plugin.research))this.toggle(quick,tr(item.label),!this.plugin.data.navigation.hiddenQuick.includes(item.kind),shown=>this.plugin.setQuickHidden(item.kind,!shown));
  button(quick,tr('恢复全部内置项'),async()=>{this.plugin.data.navigation.hiddenQuick=[];await this.plugin.save();this.plugin.renderSidebars();this.render();});
  const other=sections.createEl('section');other.dataset.category='other';other.createEl('h3',{text:tr('其他目录')});this.order(other,'other');button(other,tr('添加目录'),()=>new LocationPicker(this.app,this.plugin,path=>void this.plugin.addOtherFolder(path).then(()=>this.render()),true).open());
  for(const item of this.plugin.navigationGroups(true).other){const row=other.createDiv('rw-navigation-entry');this.toggle(row,item.name,!this.plugin.data.navigation.hiddenOther.includes(item.key),shown=>this.plugin.setOtherHidden(item.key,!shown));row.createEl('small',{text:item.path+(item.valid?'':tr(' · 关联位置不可用，可重新关联或隐藏')),cls:'rw-muted'});button(row,tr('编辑显示信息'),()=>new EntryEditor(this.app,this.plugin,NAV_SCOPE,item.key,()=>this.render()).open());if(this.plugin.data.navigation.otherFolders.includes(item.key))button(row,tr('移除快捷入口'),()=>this.plugin.removeOtherFolder(item.key).then(()=>this.render()));}
  other.createEl('p',{text:tr('日期取文件系统的文件夹属性，不读取正文或聚合子文件；同步/复制可能重置日期，未知日期排在末尾。'),cls:'rw-muted'});
  const selectCategory=(category:string)=>{this.category=category;for(const pane of Array.from(sections.children) as HTMLElement[])pane.hidden=pane.dataset.category!==category;for(const tab of Array.from(tabs.children) as HTMLElement[]){const current=tab.dataset.category===category;tab.setAttribute('aria-selected',String(current));tab.tabIndex=current?0:-1;}};
  for(const [category,label] of [['workbench','工作台'],['other','其他目录'],['quick','快速访问'],['tools','工具']]){const tab=button(tabs,tr(label),()=>selectCategory(category));tab.dataset.category=category;tab.setAttribute('role','tab');tab.addEventListener('keydown',event=>{if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;event.preventDefault();const items=Array.from(tabs.children) as HTMLElement[],next=items[(items.indexOf(tab)+(event.key==='ArrowRight'?1:items.length-1))%items.length];selectCategory(next.dataset.category!);next.focus();});}selectCategory(this.category);
  button(el,tr('关闭'),()=>this.close());
 }
 onClose(){this.plugin.modalClosed(this);this.contentEl.empty();}
}

class HomeModulesModal extends Modal {
 constructor(app:App,private plugin:ResearchWorkbench){super(app);}
 onOpen(){this.plugin.modalOpened(this);this.render();}
 render(){const el=this.contentEl;el.empty();el.createEl('h2',{text:tr('自定义首页内容')});el.createEl('p',{text:tr('上方资料入口与文稿固定显示；下方选择科研／教育工具及快速访问，可调整顺序。仅保存当前 Vault，切换资料配置保留选择。'),cls:'rw-muted'});
  new Setting(el).setName(tr('主页小组件网格')).setDesc(tr('启用拖动及小／宽／大尺寸，主题切换保留布局。')).addToggle(toggle=>toggle.setValue(this.plugin.data.homeGrid.enabled).onChange(async enabled=>{this.plugin.data.homeGrid.enabled=enabled;await this.plugin.save();this.plugin.renderAll();this.render();}));
  const available=[...new Map([...availableHomeModules(this.plugin.data.profile),...TOOL_ITEMS.filter(t=>this.plugin.data.tools.includes(t.kind))].map(t=>[t.kind,t])).values()],selected=this.plugin.data.homeModules;
  const save=async()=>{await this.plugin.save();this.plugin.renderAll();this.render();};
  for(const key of [...selected,...available.map(x=>x.kind).filter(k=>!selected.includes(k))]){const item=available.find(x=>x.kind===key);if(!item)continue;const row=el.createDiv('rw-home-module-option');row.dataset.module=key;const label=row.createEl('label'),toggle=label.createEl('input',{type:'checkbox',attr:{ 'aria-label':tr('显示')+tr(item.label)}});toggle.checked=selected.includes(key);label.appendText(tr(item.label));toggle.onchange=()=>{this.plugin.data.homeModules=toggle.checked?[...selected,key]:selected.filter(k=>k!==key);void save();};if(toggle.checked)for(const [delta,text,icon] of [[-1,'上移','arrow-up'],[1,'下移','arrow-down']] as const){const visible=selected.filter(k=>available.some(a=>a.kind===k)),at=visible.indexOf(key),other=visible[at+delta];const move=iconButton(row,tr(text)+(englishUI()?' ':'')+tr(item.label),icon,async()=>{if(!other)return;const a=selected.indexOf(key),b=selected.indexOf(other);[selected[a],selected[b]]=[selected[b],selected[a]];await save();});move.disabled=!other;}}
  button(el,tr('关闭'),()=>this.close());
 }
 onClose(){this.plugin.modalClosed(this);this.contentEl.empty();}
}

class CardPicker extends FuzzySuggestModal<TFile|TFolder> {
 constructor(app:App,private plugin:ResearchWorkbench,private cardScope:string,private done?:()=>void){super(app);this.setPlaceholder(tr('选择已有目录或 Markdown 笔记（只添加入口）'));}
 getItems(){return this.app.vault.getAllLoadedFiles().filter((f):f is TFile|TFolder=>f!==this.app.vault.getRoot()&&this.plugin.isAllowed(f.path)&&(f instanceof TFolder||f instanceof TFile&&cardFile(f.extension))).sort(compare);}
 getItemText(f:TFile|TFolder){return f.path;}
 onChooseItem(f:TFile|TFolder){void this.plugin.addCard(this.cardScope,f.path).then(()=>this.done?.());}
}

class LocationPicker extends FuzzySuggestModal<TFile|TFolder> {
 constructor(app:App,private plugin:ResearchWorkbench,private choose:(path:string)=>void,private foldersOnly=false){super(app);this.setPlaceholder(foldersOnly?tr('选择已有文件夹'):tr('选择已有文件夹或文稿，仅更改入口关联'));}
 getItems(){return this.app.vault.getAllLoadedFiles().filter((f):f is TFile|TFolder=>f!==this.app.vault.getRoot()&&this.plugin.isAllowed(f.path)&&(f instanceof TFolder||!this.foldersOnly&&f instanceof TFile&&cardFile(f.extension))).sort(compare);}
 getItemText(f:TFile|TFolder){return f.path;}onChooseItem(f:TFile|TFolder){this.choose(f.path);}
}
class RestorePicker extends FuzzySuggestModal<string> {
 constructor(app:App,private plugin:ResearchWorkbench,private entryScope:string,private paths:string[]){super(app);this.setPlaceholder(tr('恢复本页已隐藏入口（真实文件未删除）'));}
 getItems(){return this.paths;}getItemText(path:string){return path;}
 onChooseItem(path:string){void this.plugin.setEntry(this.entryScope,path,{hidden:false});}
}
class RealRenameModal extends Modal {
 constructor(app:App,private plugin:ResearchWorkbench,private file:TFile|TFolder){super(app);}
 onOpen(){let next=this.file.name;this.contentEl.createEl('h2',{text:tr(this.file instanceof TFolder?'重命名真实文件夹':'重命名真实文稿')});this.contentEl.createEl('p',{text:this.file.path,cls:'rw-path'});this.contentEl.createEl('p',{text:tr('修改磁盘中的真实名称；内部链接按 Obsidian 当前设置更新。显示别名请用「编辑入口显示信息」。')});new Setting(this.contentEl).setName(tr('新的真实名称')).addText(t=>{t.inputEl.setAttribute('aria-label',tr('新的真实名称'));t.setValue(next).onChange(v=>next=v);window.setTimeout(()=>{t.inputEl.focus();t.inputEl.select();},0);});const error=this.contentEl.createEl('p',{cls:'rw-rename-error',attr:{role:'status'}});new Setting(this.contentEl).addButton(b=>b.setButtonText(tr('取消')).onClick(()=>this.close())).addButton(b=>b.setButtonText(tr('确认真实重命名')).setCta().onClick(async()=>{b.setDisabled(true);try{await this.plugin.renameReal(this.file.path,next);this.close();}catch(e){error.setText(uiError(e));b.setDisabled(false);}}));}
 onClose(){this.contentEl.empty();}
}
class MovePicker extends FuzzySuggestModal<TFolder> {
 constructor(app:App,private plugin:ResearchWorkbench,private file:TFile|TFolder){super(app);this.setPlaceholder(tr(file instanceof TFolder?'移动真实文件夹到已有目录…':'移动真实文稿到已有目录…'));}
 getItems(){return this.app.vault.getAllLoadedFiles().filter((f):f is TFolder=>{if(!(f instanceof TFolder))return false;try{this.plugin.moveDestination(this.file.path,f.path);return true;}catch{return false;}}).sort(compare);}
 getItemText(folder:TFolder){return folder===this.app.vault.getRoot()?tr('库根目录'):folder.path;}
 async onChooseItem(folder:TFolder){try{await this.plugin.moveReal(this.file.path,folder.path);}catch(e){new Notice(uiError(e));}}
}
class EntryEditor extends Modal {
 constructor(app:App,private plugin:ResearchWorkbench,private entryScope:string,private target:string,private done?:()=>void){super(app);}
 onOpen(){
  const existing=this.plugin.entry(this.entryScope,this.target);let name=this.plugin.sharedTitle(existing?.destination||this.target),description=existing?.description??'',destination=existing?.destination||this.target;
  this.contentEl.createEl('h2',{text:tr('编辑入口')});this.contentEl.createEl('p',{text:tr('显示名称由同一真实路径的入口共享；简介、关联位置和显示范围仍分别管理，不改真实名称。')});
  this.contentEl.createEl('p',{text:this.target,cls:'rw-path'});
  new Setting(this.contentEl).setName(tr('显示名称')).addText(t=>{t.inputEl.setAttribute('aria-label',tr('显示名称'));t.setValue(name).setPlaceholder(this.plugin.label(this.target,this.entryScope)).onChange(v=>name=v);});
  if(!this.entryScope||this.entryScope===NAV_SCOPE){const location=new Setting(this.contentEl).setName(tr('关联位置')).setDesc(destination).addButton(b=>b.setButtonText(tr('选择已有位置')).onClick(()=>new LocationPicker(this.app,this.plugin,path=>{destination=path;location.setDesc(path);},this.entryScope===NAV_SCOPE).open())).addButton(b=>b.setButtonText(tr('恢复原关联位置')).onClick(()=>{destination=this.target;location.setDesc(destination);}));}
  new Setting(this.contentEl).setName(tr('简介')).addTextArea(t=>{t.inputEl.setAttribute('aria-label',tr('简介'));t.setValue(description).onChange(v=>description=v);});
  new Setting(this.contentEl).addButton(b=>b.setButtonText(tr('恢复默认显示')).onClick(async()=>{await this.plugin.setEntry(this.entryScope,this.target,{title:undefined,description:undefined});this.done?.();this.close();})).addButton(b=>b.setButtonText(tr('保存显示信息')).setCta().onClick(async()=>{await this.plugin.setEntry(this.entryScope,this.target,{title:name.trim(),description,destination:this.entryScope&&this.entryScope!==NAV_SCOPE||destination===this.target?undefined:destination});this.done?.();this.close();}));
  const real=this.app.vault.getAbstractFileByPath(existing?.destination||this.target);if(real&&real!==this.app.vault.getRoot()&&(real instanceof TFile||real instanceof TFolder)&&real.path){const area=this.contentEl.createDiv('rw-real-rename');area.createEl('h3',{text:real instanceof TFolder?tr('重命名真实文件夹'):tr('重命名真实文件')});area.createEl('p',{text:tr('当前真实名称：')+real.name,cls:'rw-path'});let next=real.name;new Setting(area).setName(tr('新的真实名称')).addText(t=>{t.inputEl.setAttribute('aria-label',tr('新的真实名称'));t.setValue(next).onChange(v=>next=v);});const error=area.createEl('p',{cls:'rw-rename-error',attr:{role:'status'}});new Setting(area).setDesc(tr('此独立操作调用 Obsidian 官方重命名，内部链接按 Obsidian 当前链接更新设置处理。')).addButton(b=>b.setButtonText(real instanceof TFolder?tr('重命名真实文件夹'):tr('重命名真实文件')).onClick(async()=>{b.setDisabled(true);try{await this.plugin.renameReal(real.path,next);this.close();}catch(e){error.setText(uiError(e));b.setDisabled(false);}}));}
 }
 onClose(){this.contentEl.empty();}
}
class HomeEditor extends Modal {
 constructor(app:App,private plugin:ResearchWorkbench){super(app);}
 onOpen(){this.plugin.modalOpened(this);let title=this.plugin.data.workbenchName,description=this.plugin.data.home.description;this.contentEl.createEl('h2',{text:tr('工作台名称与简介')});new Setting(this.contentEl).setName(tr('工作台名称')).addText(t=>{t.inputEl.setAttribute('aria-label',tr('工作台名称'));t.setValue(title).onChange(v=>title=v);});new Setting(this.contentEl).setName(tr('工作台简介')).addTextArea(t=>{t.inputEl.setAttribute('aria-label',tr('工作台简介'));t.setValue(description).onChange(v=>description=v);});new Setting(this.contentEl).addButton(b=>b.setButtonText(tr('保存首页信息')).setCta().onClick(async()=>{await this.plugin.setWorkbenchName(title);await this.plugin.setHome(this.plugin.data.home.title,description);this.close();}));}
 onClose(){this.plugin.modalClosed(this);this.contentEl.empty();}
}

class WorkbenchSettings extends PluginSettingTab {
 constructor(app:App,private plugin:ResearchWorkbench){super(app,plugin);}
 display(){const el=this.containerEl;el.empty();el.createEl('h2',{text:this.plugin.data.workbenchName});el.createEl('p',{text:tr('设置仅保存在当前 Vault；显示编辑与真实重命名使用独立操作。')});
  new Setting(el).setName(tr('界面语言')).setDesc(tr('仅影响当前 Vault 的工作台，保留宿主语言与用户原文。')).addDropdown(d=>d.addOptions({system:tr('跟随 Obsidian'),zh:tr('简体中文'),en:'English'}).setValue(this.plugin.data.uiLanguage).onChange(async v=>{await this.plugin.changeUILanguage(v==='zh'||v==='en'?v:'system');this.display();}));
  new Setting(el).setName(tr('统一导航设置')).addButton(b=>b.setButtonText(tr('导航设置')).onClick(()=>new NavigationSettings(this.app,this.plugin).open()));
  new Setting(el).setName(tr('首页启动欢迎语')).setDesc(tr('每次 Obsidian 启动会话最多一次；初始恢复文稿时不显示，稍后回首页也不补弹。约 3.5 秒消失，默认关闭。')).addToggle(t=>t.setValue(this.plugin.data.welcome.enabled).onChange(async enabled=>{this.plugin.data.welcome.enabled=enabled;if(!enabled)for(const leaf of this.app.workspace.getLeavesOfType(MAIN))if(leaf.view instanceof WorkbenchView)leaf.view.clearWelcome();await this.plugin.save();}));
  new Setting(el).setName(tr('自定义欢迎语')).setDesc(tr('仅当前 Vault；留空不显示，最多 300 字。')).addText(t=>t.setValue(this.plugin.data.welcome.text).onChange(async text=>{if(this.plugin.data.generatedDefaults)this.plugin.data.generatedDefaults.welcome=false;this.plugin.data.welcome.text=text.slice(0,300);await this.plugin.save();}));
  new Setting(el).setName(tr('保留其他已展开目录')).setDesc(tr('切换文稿时保留其他已展开分支，默认关闭。')).addToggle(t=>t.setValue(this.plugin.data.keepTreeBranches).onChange(async enabled=>{this.plugin.data.keepTreeBranches=enabled;await this.plugin.save();}));
  new Setting(el).setName(tr('文稿分组')).addToggle(t=>t.setValue(this.plugin.data.groupDocuments).onChange(async value=>{this.plugin.data.groupDocuments=value;await this.plugin.save();this.plugin.renderAll();}));
  new Setting(el).setName(tr('卡片大小')).addDropdown(d=>d.addOptions({large:tr('大'),medium:tr('中'),small:tr('小')}).setValue(this.plugin.data.cardSize).onChange(async size=>{this.plugin.data.cardSize=size as Data['cardSize'];this.plugin.data.deviceCardSizes[Platform.isMobile?'mobile':'desktop']=this.plugin.data.cardSize;await this.plugin.save();this.plugin.renderAll();}));
  new Setting(el).setName(tr('工作台名称与简介')).addButton(b=>b.setButtonText(tr('编辑首页')).onClick(()=>new HomeEditor(this.app,this.plugin).open()));
  new Setting(el).setName(tr('首页称呼')).setDesc(tr('可选，仅当前 Vault；留空不加称呼。')).addText(t=>{t.inputEl.maxLength=60;t.inputEl.setAttribute('aria-label',tr('首页称呼'));t.setValue(this.plugin.data.nickname).onChange(async text=>{this.plugin.data.nickname=text.trim().slice(0,60);await this.plugin.save();this.plugin.renderAll();});});
  const themeLabel=el.createDiv({text:tr('Quiet 显示名：')+(this.plugin.data.theme.alias||tr('Quiet｜静谧')),cls:'rw-muted'});
  new Setting(el).setName(tr('工作台主题')).setDesc(tr('Quiet / Ink 可选作用于整个当前库；不改写原生主题设置，关闭或卸载恢复原外观。')).addDropdown(d=>d.addOptions({native:tr('跟随 Obsidian'),quiet:tr('Quiet｜静谧'),ink:tr('Ink｜墨色')}).setValue(this.plugin.data.theme.id).onChange(async id=>{this.plugin.data.theme.id=id==='ink'?'ink':id==='quiet'?'quiet':'native';await this.plugin.save();this.plugin.refreshAppearance();}));
  new Setting(el).setName(tr('主题明暗')).addDropdown(d=>d.addOptions({system:tr('跟随 Obsidian'),light:tr('浅色'),dark:tr('深色')}).setValue(this.plugin.data.theme.mode).onChange(async mode=>{this.plugin.data.theme.mode=mode as Data['theme']['mode'];await this.plugin.save();this.plugin.refreshAppearance();}));
  new Setting(el).setName(tr('主题作用范围')).setDesc(tr('整个库：使用 Obsidian 标准颜色变量统一原生阅读/编辑、文件树、标签与面板。第三方自绘区域可能保留自身外观。已明确保存的旧作用范围会保留。')).addDropdown(d=>d.addOptions({workbench:tr('仅工作台（兼容旧版）'),vault:tr('整个当前 Vault')}).setValue(this.plugin.data.theme.scope).onChange(async scope=>{this.plugin.data.theme.scope=scope as Data['theme']['scope'];await this.plugin.save();this.plugin.refreshAppearance();}));
  new Setting(el).setName(tr('Quiet 本地显示别名')).setDesc(tr('留空使用公共名称；只改本库显示，不创建第二套主题。')).addText(t=>{t.inputEl.maxLength=60;t.inputEl.setAttribute('aria-label',tr('Quiet 本地显示别名'));t.setValue(this.plugin.data.theme.alias).onChange(async text=>{this.plugin.data.theme.alias=text.trim().slice(0,60);themeLabel.textContent=tr('Quiet 显示名：')+(this.plugin.data.theme.alias||tr('Quiet｜静谧'));await this.plugin.save();});});
  new Setting(el).setName(tr('资料配置')).setDesc(tr('通用按目录浏览；科研与教育可标记任意目录为项目，写作仅提供作品概览。切换保留入口、收藏与工作区布局。')).addDropdown(d=>d.addOptions({generic:tr('通用'),research:tr('科研'),education:tr('教育'),writing:tr('写作')}).setValue(this.plugin.data.profile).onChange(async v=>{this.plugin.data.profile=v as Data['profile'];await this.plugin.save();this.plugin.reindex();}));
  const location=new Setting(el).setName(tr('固定位置快捷新建')).setDesc((this.plugin.data.newNoteFolder??this.plugin.roots[0]??tr('Obsidian 默认新建位置'))+tr('；仅供固定位置快捷新建命令，顶部创建按当前目录。')).addButton(b=>b.setButtonText(tr('选择文件夹')).onClick(()=>new LocationPicker(this.app,this.plugin,async path=>{if(!(this.app.vault.getAbstractFileByPath(path) instanceof TFolder)){new Notice(tr('请选择文件夹。'));return;}this.plugin.data.newNoteFolder=path;await this.plugin.save();location.setDesc(path);},true).open())).addButton(b=>b.setButtonText(tr('使用库根目录')).onClick(async()=>{this.plugin.data.newNoteFolder='';await this.plugin.save();location.setDesc(tr('库根目录'));}));
  new Setting(el).setName(tr('额外排除路径')).setDesc(tr('每行一个 Vault 相对路径或目录。隐藏目录、缓存及敏感文件名始终排除。')).addTextArea(t=>t.setValue(this.plugin.data.excludes.join('\n')).onChange(async v=>{this.plugin.data.excludes=v.split('\n').map(s=>s.trim()).filter(Boolean);await this.plugin.save();this.plugin.reindex();}));
  new Setting(el).setName(tr('打开工作台')).addButton(b=>b.setButtonText(tr('打开')).onClick(()=>this.plugin.open()));
  new Setting(el).setName(tr('手动入口')).setDesc(tr('首页及目录页点击「添加入口」选择已有目标；卡片上的「移除入口」只删除导航配置。')).addButton(b=>b.setButtonText(tr('添加首页入口')).onClick(()=>new CardPicker(this.app,this.plugin,'').open()));
  if(!Platform.isMobile){
   const connected=this.plugin.hasDesktop();
   new Setting(el).setName(tr('桌面扩展')).setDesc(tr(connected?'桌面扩展已连接，直接系统文件操作可用。':'桌面扩展未连接。安装并启用 Folio Workbench Desktop 后可直接执行系统文件操作；未上架时请等待社区审核。'))
    .addButton(b=>b.setButtonText(tr(connected?'查看桌面扩展':'安装桌面扩展')).onClick(()=>{window.open('obsidian://show-plugin?id=folio-workbench-desktop&vault='+encodeURIComponent(this.app.vault.getName()));}));
  }
  if(!Platform.isMobile)new Setting(el).setName(tr('桌面左侧布局')).setDesc(tr('左上工作台导航、左下原生 Files；保留其他插件页签与右栏。')).addButton(b=>b.setButtonText(tr('应用布局')).onClick(()=>this.plugin.desktopLayout()));
  const history=el.createEl('details',{cls:'rw-release-history'});history.createEl('summary',{text:tr('版本更新日志')});
  for(const [version,text] of (englishUI()?EN_RELEASE_HISTORY:RELEASE_HISTORY)){const item=history.createEl('details');item.createEl('summary',{text:version});item.createEl('p',{text});}
 }
}
