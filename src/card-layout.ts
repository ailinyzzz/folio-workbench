import type {CardSize} from './preferences';

export function uniformCardSize(available:number,groupCount:number,size:CardSize,mobile:boolean){
 const limits=mobile?{small:[108,162],medium:[145,188],large:[155,220]}:{small:[142,162],medium:[150,188],large:[168,220]};
 const [min,max]=limits[size],gap=mobile?8:16;
 const space=Math.max(1,available);
 const capacity=Math.max(1,Math.floor((space+gap)/(min+gap)));
 const columns=Math.max(1,Math.min(capacity,Math.max(1,groupCount)));
 const width=Math.min(max,(space-(columns-1)*gap)/columns);
 const ratio=size==='large'?3/4:4/5;
 return {width:Math.floor(width),height:Math.max(mobile?108:130,Math.round(width/ratio)),gap,columns};
}
