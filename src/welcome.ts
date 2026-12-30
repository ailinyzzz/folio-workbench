export const WELCOME_MS=3500;
export interface WelcomeSession {consumed:boolean;}
const sessionKey=Symbol.for('folio-workbench.welcome-sessions');
export function welcomeSession(app:object):WelcomeSession {
 const registry=globalThis as typeof globalThis&{[sessionKey]?:WeakMap<object,WelcomeSession>};
 const map=registry[sessionKey]??(registry[sessionKey]=new WeakMap());
 let session=map.get(app);if(!session){session={consumed:false};map.set(app,session);}return session;
}
// Application/Vault session shared across views and plugin reloads. A restored
// document consumes its initial landing; later home visits do not welcome.
export class WelcomeToast {
 private timer:number|undefined;private el?:HTMLElement;
 constructor(private win:Window,private session:WelcomeSession){}
 land(root:HTMLElement,home:boolean,options:{enabled:boolean;text:string}){
  if(this.session.consumed)return;this.session.consumed=true;
  if(!home||!options.enabled||!options.text.trim())return;
  this.el=root.createDiv({cls:'rw-welcome-toast',text:options.text.trim(),attr:{role:'status'}});
  this.el.style.top=Math.max(64,(root.querySelector<HTMLElement>('.rw-body')?.offsetTop||0)+12)+'px';
  this.timer=this.win.setTimeout(()=>this.clear(),WELCOME_MS);
 }
 clear(){if(this.timer!==undefined)this.win.clearTimeout(this.timer);this.timer=undefined;this.el?.remove();this.el=undefined;}
 sync(root:HTMLElement,home:boolean){if(!home)this.clear();else if(this.el&&!this.el.isConnected)root.append(this.el);}
}
