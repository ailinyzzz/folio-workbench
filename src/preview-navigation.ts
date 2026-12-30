// This navigation owns only the already rendered, read-only preview DOM.
// Element references (not heading slugs) distinguish duplicate/special titles.
export function previewNavigation(stage:HTMLElement,body:HTMLElement,preview:HTMLElement,register:(cleanup:()=>void)=>void,onJump:()=>void,translate:(text:string)=>string=text=>text){
 const headings=Array.from(preview.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')).filter(h=>h.textContent?.trim());
 if(!headings.length)return;
 const doc=body.ownerDocument,win=doc.defaultView!;
 const root=stage.createDiv('rw-preview-toc');root.setAttribute('aria-label',translate('当前预览大纲'));
 const trigger=root.createEl('button',{cls:'rw-toc-trigger',attr:{'aria-label':translate('展开当前预览大纲'),'aria-expanded':'false'}});trigger.type='button';
 const panel=root.createDiv('rw-toc-panel');panel.hidden=true;panel.createEl('strong',{text:translate('文稿大纲')});
 const list=panel.createDiv('rw-toc-list');let current=-1,frame=0,disposed=false;
 const open=(value:boolean)=>{panel.hidden=!value;root.toggleClass('is-open',value);trigger.setAttribute('aria-expanded',String(value));};
 const listen=(el:EventTarget,type:string,fn:EventListener,options?:AddEventListenerOptions)=>{el.addEventListener(type,fn,options);register(()=>el.removeEventListener(type,fn,options));};
 const buttons=headings.map((heading,index)=>{
  const level=Number(heading.tagName.slice(1)),text=heading.textContent!.trim();
  const marker=trigger.createEl('span',{cls:'rw-toc-marker'});marker.style.setProperty('--rw-heading-level',String(level));
  const b=list.createEl('button',{text,attr:{title:text},cls:'rw-toc-item'});b.type='button';b.style.setProperty('--rw-heading-level',String(level));
  listen(b,'click',()=>{if(disposed)return;let parent=heading.parentElement;while(parent&&parent!==preview){if(parent.tagName==='DETAILS')(parent as HTMLDetailsElement).open=true;parent=parent.parentElement;}onJump();body.scrollTop=Math.max(0,body.scrollTop+heading.getBoundingClientRect().top-body.getBoundingClientRect().top-8);setCurrent(index);body.dispatchEvent(new win.Event('scroll'));});
  return {b,marker};
 });
 function setCurrent(index:number){if(index===current)return;current=index;buttons.forEach(({b,marker},i)=>{b.toggleClass('is-current',i===index);marker.toggleClass('is-current',i===index);if(i===index)b.setAttribute('aria-current','location');else b.removeAttribute('aria-current');});}
 const update=()=>{frame=0;if(disposed)return;const top=body.getBoundingClientRect().top+16;let index=0;headings.forEach((h,i)=>{if(h.getClientRects().length&&h.getBoundingClientRect().top<=top)index=i;});setCurrent(index);};
 listen(body,'scroll',()=>{if(!frame)frame=win.requestAnimationFrame(update);},{passive:true});
 listen(body,'load',()=>{if(!frame)frame=win.requestAnimationFrame(update);},{capture:true});
 listen(win,'resize',()=>{if(!frame)frame=win.requestAnimationFrame(update);},{passive:true});
 listen(root,'mouseenter',()=>open(true));listen(root,'mouseleave',()=>{if(!root.contains(doc.activeElement))open(false);});
 listen(root,'focusin',()=>open(true));listen(root,'focusout',e=>{if(!root.contains((e as FocusEvent).relatedTarget as Node|null))open(false);});
 // A touch/click first focuses the trigger, which already opens the panel.
 // Do not immediately toggle it shut in the following native click event.
 listen(trigger,'click',()=>open(true));
 listen(root,'keydown',e=>{if((e as KeyboardEvent).key==='Escape'){e.stopPropagation();trigger.focus({preventScroll:true});open(false);}});
 register(()=>{disposed=true;if(frame)win.cancelAnimationFrame(frame);root.remove();});update();
}
