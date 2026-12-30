/** The native navbar owns its own visibility. This helper calculates only the
 * workbench overlay inset; a missing/unmeasurable native bar gets a safe fallback. */
export function mobileBottomClearance(rootBottom:number,barTop:number|undefined,hidden:boolean,safeInset=0):number{
 const edge=Math.max(8,safeInset+8);
 if(hidden&&barTop===undefined)return edge;
 if(barTop===undefined)return Math.max(edge,76+safeInset);
 if(!hidden&&barTop>=rootBottom+8)return edge;
 return Math.max(edge,hidden?0:64+safeInset,rootBottom-barTop+8);
}
export function mobileGripClearance(root:{left:number;right:number;bottom:number},actions:{left:number;right:number;top:number;bottom:number}[],nativeClearance:number,safeInset:number,hidden:boolean):number{
 const edge=Math.max(8,safeInset+8);
 if(hidden&&!actions.length)return edge;
 if(!actions.length||root.right-root.left<340)return nativeClearance;
 const center=(root.left+root.right)/2,half=48;
 // The 90px transparent grip is allowed into the center gap only after
 // measuring actual native action hit boxes. Unknown layouts keep the safe inset.
 return actions.some(a=>a.left<center+half&&a.right>center-half&&a.bottom>root.bottom-nativeClearance-8)?nativeClearance:edge;
}
type NativeNavbar={onScroll?:(element:HTMLElement,position:number)=>void;hideNavigation?:()=>void;restoreNavigation?:(animate?:boolean)=>void;containerEl?:HTMLElement;isHeld?:boolean;hiddenForKeyboard?:boolean};
type Options={host?:NativeNavbar;active:()=>boolean;phone:()=>boolean;autoFullscreen:()=>boolean};
export function scrollBounds(el:Pick<HTMLElement,'scrollTop'|'scrollHeight'|'clientHeight'>){const max=Math.max(0,el.scrollHeight-el.clientHeight);return {max,position:Math.max(0,Math.min(max,el.scrollTop))};}
export function anchoredScroll(position:number,oldTop:number,newTop:number,max:number){return Math.max(0,Math.min(max,position+newTop-oldTop));}
/** The native navbar owns visibility. Route deliberate scroll direction changes,
 * keep the reading anchor through host inset changes, and do not replay clicks. */
export function bindMobileViewport(root:HTMLElement,options:Options):(restore?:boolean)=>void {
 const doc=root.ownerDocument,win=doc.defaultView!,host=options.host;
 const listeners:Array<()=>void>=[];let frame=0,keyboard=false,engagedUntil=0,disposed=false;
 let current:HTMLElement|undefined,previous=0,anchorTop=0,directionTotal=0,gesture=false;
 const hidden=()=>doc.body.classList.contains('is-hidden-nav');let lastHidden=hidden();
 const eligible=()=>!keyboard&&options.active()&&options.phone()&&options.autoFullscreen()&&!host?.isHeld&&!host?.hiddenForKeyboard;
 const listen=(target:EventTarget,type:string,fn:EventListener,opts?:AddEventListenerOptions)=>{target.addEventListener(type,fn,opts);listeners.push(()=>target.removeEventListener(type,fn,opts));};
 const currentBar=()=>host?.containerEl||doc.querySelector<HTMLElement>('.mobile-navbar')||undefined;
 const scroller=()=>root.querySelector<HTMLElement>('.rw-preview-scroll')||root.querySelector<HTMLElement>('.rw-mobile-body')||undefined;
 const scrollElement=(target:EventTarget|null)=>{const el=target as HTMLElement|null;return el?.closest?.<HTMLElement>('.rw-preview-scroll,.rw-mobile-body');};
 const snapshot=(el:HTMLElement)=>{current=el;previous=scrollBounds(el).position;anchorTop=el.getBoundingClientRect().top;};
 const anchor=()=>{
  const el=current?.isConnected?current:scroller();if(!el)return;
  if(el!==current){snapshot(el);lastHidden=hidden();return;}
  const state=hidden(),top=el.getBoundingClientRect().top,bounds=scrollBounds(el);
  if(state!==lastHidden){
   // The host changes its header spacing synchronously. Reposition the scroll
   // origin by the same amount before paint; do not interpret that adjustment
   // as a user's reverse swipe. At the start/end only the valid range is used.
   if(previous>1&&Number.isFinite(top)&&Number.isFinite(anchorTop)){const next=anchoredScroll(previous,anchorTop,top,bounds.max);if(Math.abs(next-bounds.position)>0.5)el.scrollTop=next;}
   previous=scrollBounds(el).position;directionTotal=0;lastHidden=state;
  }
  anchorTop=top;
 };
 const set=(name:string,value:number)=>{const next=Math.round(value)+'px';if(root.style.getPropertyValue(name)!==next)root.style.setProperty(name,next);};
 const sync=()=>{
  frame=0;if(disposed||!root.isConnected)return;anchor();
  const bar=currentBar(),r=root.getBoundingClientRect(),b=bar?.getBoundingClientRect(),style=bar?win.getComputedStyle(bar):undefined;
  const hostHidden=hidden();
  const measurable=!!b&&b.height>0&&style?.display!=='none'&&style?.visibility!=='hidden'&&(!hostHidden||Number(style?.opacity||1)>0.03)&&b.top<r.bottom+8;
  const safe=parseFloat(win.getComputedStyle(doc.body).getPropertyValue('--safe-area-inset-bottom'))||0;
  const nativeClearance=mobileBottomClearance(r.bottom,measurable?b!.top:(!hostHidden&&b&&b.top>=r.bottom+8?b.top:undefined),hostHidden,safe);
  set('--rw-native-clearance',nativeClearance);
  const actions=measurable&&bar?Array.from(bar.querySelectorAll<HTMLElement>('.mobile-navbar-action')).flatMap(action=>{const rect=action.getBoundingClientRect(),style=win.getComputedStyle(action);return rect.width>0&&rect.height>0&&style.display!=='none'&&style.visibility!=='hidden'?[rect]:[];}):[];
  set('--rw-grip-clearance',mobileGripClearance(r,actions,nativeClearance,safe,hostHidden&&!measurable));
 };
 const schedule=()=>{if(!frame&&!disposed)frame=win.requestAnimationFrame(sync);};
 const start=(event:Event)=>{const el=scrollElement(event.target);if(el&&root.contains(el)){snapshot(el);gesture=event.type==='wheel';directionTotal=0;engagedUntil=gesture?Date.now()+1000:0;}};
 for(const event of ['touchstart','pointerdown','wheel'])listen(root,event,start,{passive:true});
 const moving=(event:Event)=>{const el=scrollElement(event.target);if(el&&root.contains(el)){if(current!==el)snapshot(el);gesture=true;engagedUntil=Date.now()+1200;}};
 listen(root,'touchmove',moving,{passive:true});listen(root,'pointermove',event=>{const e=event as PointerEvent;if(e.pointerType==='touch'&&e.buttons)moving(e);},{passive:true});
 listen(root,'touchend',()=>{if(gesture)engagedUntil=Date.now()+1000;},{passive:true});
 listen(root,'scroll',event=>{
  const el=event.target as HTMLElement;if(!el?.matches?.('.rw-mobile-body,.rw-preview-scroll'))return;
  if(el!==current){snapshot(el);return;}
  if(hidden()!==lastHidden){anchor();return;}
  const bounds=scrollBounds(el),now=bounds.position,old=previous;previous=now;anchorTop=el.getBoundingClientRect().top;
  if(!eligible()||!gesture||Date.now()>engagedUntil){directionTotal=0;return;}
  // WKWebView can report negative/over-maximum offsets during elastic bounce.
  // Clamp those, and disregard tiny boundary reversals before a real swipe.
  if(el.scrollTop<0||el.scrollTop>bounds.max+1)return;
  const delta=now-old;if(!delta)return;if(Math.sign(delta)!==Math.sign(directionTotal))directionTotal=0;directionTotal+=delta;
  if(Math.abs(directionTotal)<8)return;
  const down=directionTotal>0;directionTotal=0;
  // The 1.16.2 host onScroll calls hide/show repeatedly and itself compares
  // raw scrollTop. Use its native visibility functions only when a genuine
  // transition is needed; this avoids re-entering the resizing loop.
  if(host?.hideNavigation&&host.restoreNavigation){
   if(down===hidden())return;
   try{down?host.hideNavigation():host.restoreNavigation();anchor();}catch{/* Unknown host version; safe layout remains. */}
  }else if(typeof host?.onScroll==='function'){
   try{host.onScroll(el,now/16);anchor();}catch{/* Optional host integration. */}
  }
  schedule();
 },{capture:true,passive:true});
 // Obsidian's window mousedown restores the bars before the corresponding click.
 // Within an actionable hidden workbench only, let the natural click finish
 // first. Never prevent default, synthesize or replay the target action.
 const actionable=(target:EventTarget|null)=>{const el=target as HTMLElement|null;const item=el?.closest?.<HTMLElement>('button:not([disabled]),a,summary,input,select,textarea,label,[role="button"]');return !!item&&root.contains(item);};
 listen(root,'mousedown',event=>{if(hidden()&&eligible()&&actionable(event.target))event.stopPropagation();});
 listen(root,'click',event=>{gesture=false;directionTotal=0;engagedUntil=0;if(!hidden()||!eligible()||!actionable(event.target))return;win.setTimeout(()=>{if(root.isConnected&&options.active()&&hidden()&&!host?.hiddenForKeyboard){try{host?.restoreNavigation?.();}catch{/* Host version changed. */}}},0);},{capture:true});
 const keyboardShow=()=>{keyboard=true;gesture=false;root.classList.add('rw-keyboard-open');schedule();};
 const keyboardHide=()=>{keyboard=false;root.classList.remove('rw-keyboard-open');schedule();};
 listen(win,'keyboardWillShow',keyboardShow);listen(win,'keyboardWillHide',keyboardHide);listen(win,'resize',schedule);if(win.visualViewport)listen(win.visualViewport,'resize',schedule);
 const bar=currentBar();if(bar)listen(bar,'transitionend',schedule);
 const observer=new win.MutationObserver(()=>{if(!disposed){anchor();schedule();}});observer.observe(doc.body,{attributes:true,attributeFilter:['class']});if(bar)observer.observe(bar,{attributes:true,attributeFilter:['class','style']});
 const resize=typeof win.ResizeObserver!=='undefined'?new win.ResizeObserver(schedule):undefined;resize?.observe(root);if(bar)resize?.observe(bar);
 const initial=scroller();if(initial)snapshot(initial);sync();schedule();
 return (restore=false)=>{disposed=true;if(frame)win.cancelAnimationFrame(frame);observer.disconnect();resize?.disconnect();listeners.forEach(remove=>remove());root.classList.remove('rw-keyboard-open');root.style.removeProperty('--rw-native-clearance');root.style.removeProperty('--rw-grip-clearance');if(restore&&options.active()&&hidden())try{host?.restoreNavigation?.(false);}catch{/* Optional host API. */}};
}
