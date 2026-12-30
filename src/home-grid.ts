export type WidgetSize='small'|'wide'|'large';
export interface HomeGrid {enabled:boolean;sizes:Record<string,WidgetSize>;}
export function homeGrid(saved:unknown):HomeGrid {
 const value=saved&&typeof saved==='object'?saved as Partial<HomeGrid>:{};
 const sizes=Object.fromEntries(Object.entries(value.sizes&&typeof value.sizes==='object'?value.sizes:{}).filter(([,size])=>['small','wide','large'].includes(size)));
 return {enabled:value.enabled===true,sizes:sizes as Record<string,WidgetSize>};
}
export function moveWidget<T extends string>(order:T[],source:T,target:T,after=false):T[]{
 if(source===target||!order.includes(source)||!order.includes(target))return [...order];
 const next=order.filter(key=>key!==source);next.splice(next.indexOf(target)+(after?1:0),0,source);return next;
}
