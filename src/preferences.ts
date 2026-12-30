import {PagePreference, BrowseItem, browseItems} from './model';
import {ThemeOptions,themeOptions} from './theme';

export const QUICK_ITEMS = [
 {kind:'recent',label:'最近打开',icon:'history'},
 {kind:'favorites',label:'收藏',icon:'star'},
 {kind:'domains',label:'按领域分类',icon:'folders'},
 {kind:'tags',label:'标签',icon:'tags'},
 {kind:'search',label:'搜索',icon:'search'}
] as const;
export type QuickKind=typeof QUICK_ITEMS[number]['kind'];
export const HOME_MODULES=[{kind:'ideas',label:'灵感便签'},{kind:'works',label:'作品管理'},{kind:'tasks',label:'待办事项'},{kind:'timeline',label:'时间计划'},{kind:'timetable',label:'课程表'},{kind:'recent',label:'最近打开'},{kind:'favorites',label:'收藏'},{kind:'domains',label:'按领域分类'},{kind:'tags',label:'标签'}] as const;
export const TOOL_ITEMS=[{kind:'tasks',label:'待办事项',icon:'list-todo'},{kind:'timeline',label:'时间计划',icon:'calendar-clock'},{kind:'timetable',label:'课程表',icon:'calendar-days'},{kind:'ideas',label:'灵感便签',icon:'lightbulb'},{kind:'works',label:'作品管理',icon:'book-open'}] as const;
export type ToolKind=typeof TOOL_ITEMS[number]['kind'];
export function defaultTools(profile:string):ToolKind[]{return profile==='research'?['tasks','timeline']:profile==='education'?['timetable']:profile==='writing'?['ideas','works']:[];}
export type CardSize='large'|'medium'|'small';
export type HomeModule=typeof HOME_MODULES[number]['kind'];
export function availableHomeModules(profile:string){return HOME_MODULES.filter(x=>x.kind==='ideas'||x.kind==='works'?profile==='writing':x.kind==='timetable'?profile==='education':x.kind==='tasks'||x.kind==='timeline'||x.kind==='domains'?profile==='research':true).map(x=>x.kind==='recent'&&profile==='writing'?{...x,label:'最近更新作品' as const}:x);}
export type NavigationGroup='workbench'|'pinned'|'other';
export interface GroupOrder {sort:'name'|'display-name'|'real-name'|'created'|'modified'|'custom'|'home';direction:'asc'|'desc';order?:string[];}
export interface NavigationOptions {hiddenQuick:QuickKind[];hiddenOther:string[];pinned:string[];otherFolders:string[];independentEntries:true;orders:Record<NavigationGroup,GroupOrder>;}
export interface WorkbenchOptions {ideaLinks:Record<string,string>;writingOverviewLinks:Record<string,string>;uiLanguage:"system"|"zh"|"en";projectFolders:string[];projectHidden:string[];projectOverviewLinks:Record<string,string>;mobileNavigation:"bottom"|"left";writingWorks:string[];writingRoles:Record<string,"chapter"|"volume"|"related"|"container">;keepTreeBranches:boolean;cardSize:CardSize;deviceCardSizes:{desktop?:CardSize;mobile?:CardSize};groupDocuments:boolean;otherMode:"cards"|"list";tools:ToolKind[];homeModules:HomeModule[];workbenchName:string;startup:'home'|'restore';nickname:string;theme:ThemeOptions;navigation:NavigationOptions;welcome:{enabled:boolean;text:string};layout:{treeWidth:number;treeCollapsed:boolean;preset:'stacked'|'parallel'};}
export function workbenchOptions(saved:any,legacyTitle='工作台',mobile=false,profile=saved?.profile||'generic'):WorkbenchOptions {
 const order=(value:any):GroupOrder=>{
  // Legacy explicit home-sync becomes a one-time snapshot, never a live coupling.
  const x=value?.sort==='home'?(Array.isArray(saved?.views)?saved.views.find((v:any)=>v?.scope==='')||{}:{}):value;
  const keys=Array.isArray(x?.order)?[...new Set(x.order.filter((p:any)=>typeof p==='string'&&p.length>0))] as string[]:undefined;
  return {sort:['display-name','real-name','created','modified','custom'].includes(x?.sort)?x.sort:x?.sort==='name'?'display-name':'real-name',direction:x?.direction==='desc'?'desc':'asc',...(keys?{order:keys}:{})};
 };
 const clean=(v:any):string[]=>Array.isArray(v)?[...new Set(v.filter((p:any)=>typeof p==='string'&&p.length>0))] as string[]:[];
 const validSize=(v:any):v is CardSize=>['large','medium','small'].includes(v);
 const deviceCardSizes:{desktop?:CardSize;mobile?:CardSize}={};
 for(const device of ['desktop','mobile'] as const)if(validSize(saved?.deviceCardSizes?.[device]))deviceCardSizes[device]=saved.deviceCardSizes[device];
 if(!saved?.deviceCardSizes&&validSize(saved?.cardSize))deviceCardSizes.desktop=saved.cardSize;
 const size=deviceCardSizes[mobile?'mobile':'desktop']||(mobile?'small':'medium');
 return {writingOverviewLinks:Object.fromEntries(Object.entries(saved?.writingOverviewLinks??{}).filter(([k,v])=>k&&typeof v==='string'&&v)) as Record<string,string>,ideaLinks:Object.fromEntries(Object.entries(saved?.ideaLinks??{}).filter(([k,v])=>k&&typeof v==='string')) as Record<string,string>,uiLanguage:saved?.uiLanguage==='zh'||saved?.uiLanguage==='en'?saved.uiLanguage:'system',projectFolders:clean(saved?.projectFolders),projectHidden:clean(saved?.projectHidden),projectOverviewLinks:Object.fromEntries(Object.entries(saved?.projectOverviewLinks??{}).filter(([k,v])=>k&&typeof v==='string'&&v)) as Record<string,string>,mobileNavigation:saved?.mobileNavigation==='left'?'left':'bottom',writingWorks:clean(saved?.writingWorks),writingRoles:Object.fromEntries(Object.entries(saved?.writingRoles??{}).filter(([k,v])=>k&&['chapter','volume','related','container'].includes(String(v)))) as WorkbenchOptions['writingRoles'],deviceCardSizes,otherMode:saved?.otherMode==="list"?"list":"cards",groupDocuments:saved?.groupDocuments===true,tools:Array.isArray(saved?.tools)?clean(saved.tools).filter(k=>TOOL_ITEMS.some(t=>t.kind===k)) as ToolKind[]:defaultTools(profile),keepTreeBranches:saved?.keepTreeBranches===true,cardSize:size,homeModules:Array.isArray(saved?.homeModules)?clean(saved.homeModules).filter(k=>HOME_MODULES.some(x=>x.kind===k)) as HomeModule[]:['recent','favorites','domains','tags'],workbenchName:typeof saved?.workbenchName==='string'&&saved.workbenchName.trim()?saved.workbenchName.trim():legacyTitle,
  startup:saved?.startup==='home'?'home':'restore',
  nickname:typeof saved?.nickname==='string'?saved.nickname.trim().slice(0,60):'',theme:themeOptions(saved?.theme),
  welcome:{enabled:saved?.welcome?.enabled===true,text:typeof saved?.welcome?.text==='string'?saved.welcome.text.slice(0,300):'欢迎回来，继续手边的事。'},
  layout:{treeWidth:typeof saved?.layout?.treeWidth==='number'&&Number.isFinite(saved.layout.treeWidth)?Math.max(160,Math.min(520,saved.layout.treeWidth)):260,treeCollapsed:saved?.layout?.treeCollapsed!==false,preset:saved?.layout?.preset==='parallel'?'parallel':'stacked'},
  navigation:{hiddenQuick:clean(saved?.navigation?.hiddenQuick).filter(k=>QUICK_ITEMS.some(q=>q.kind===k)) as QuickKind[],hiddenOther:clean(saved?.navigation?.hiddenOther),pinned:clean(saved?.navigation?.pinned),otherFolders:clean(saved?.navigation?.otherFolders),independentEntries:true,orders:{workbench:order(saved?.navigation?.orders?.workbench),pinned:order(saved?.navigation?.orders?.pinned||{sort:'custom',order:clean(saved?.navigation?.pinned)}),other:order(saved?.navigation?.orders?.other)}}};
}
export function navigationItems<T extends BrowseItem>(items:T[],order:GroupOrder,home:Partial<PagePreference>):T[] {
 return browseItems(items,{...(order.sort==='home'?{sort:home.sort,direction:home.direction,order:home.order}:{sort:order.sort,direction:order.direction,order:order.order}),content:'folders'});
}
export function inScope(path:string,scope:string):boolean {
 const root=scope==='/'?'':scope;return !root||path===root||path.startsWith(root+'/');
}
