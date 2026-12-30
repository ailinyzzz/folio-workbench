/** Versioned, vault-local optional desktop capability. No plugin-manager access. */
export const DESKTOP_PROBE='folio-workbench:desktop:v1:probe';
export const DESKTOP_REQUEST='folio-workbench:desktop:v1:request';
export const DESKTOP_CHANGED='folio-workbench:desktop:v1:changed';
export type DesktopAction='reveal'|'open';
type EventBus={trigger(name:string,...data:unknown[]):void};
export type DesktopProbe={version:1;accept:()=>void};
export type DesktopRequest={version:1;action:DesktopAction;path:string;claim:(run:()=>Promise<void>)=>boolean};
export function desktopAvailable(bus:EventBus):boolean {
 let found=false;
 bus.trigger(DESKTOP_PROBE,{version:1,accept:()=>{found=true;}} satisfies DesktopProbe);
 return found;
}
export function requestDesktop(bus:EventBus,action:DesktopAction,path:string):Promise<void>|undefined {
 let result:Promise<void>|undefined;
 bus.trigger(DESKTOP_REQUEST,{version:1,action,path,claim:run=>{
  if(result)return false;
  result=Promise.resolve().then(run);
  return true;
 }} satisfies DesktopRequest);
 return result;
}
export function isDesktopProbe(value:unknown):value is DesktopProbe {
 const v=value as Partial<DesktopProbe>|null;
 return !!v&&v.version===1&&typeof v.accept==='function';
}
export function isDesktopRequest(value:unknown):value is DesktopRequest {
 const v=value as Partial<DesktopRequest>|null;
 return !!v&&v.version===1&&(v.action==='open'||v.action==='reveal')&&typeof v.path==='string'&&typeof v.claim==='function';
}
