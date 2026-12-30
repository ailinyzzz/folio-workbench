/** Natural manuscript ordinals. Unnumbered names retain their locale order. */
const digits:Record<string,number>={零:0,〇:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
const units:Record<string,number>={十:10,百:100,千:1000,万:10000};
export function chineseOrdinal(text:string):number|undefined {
 const s=text.normalize('NFKC').replace(/廿/g,'二十').replace(/卅/g,'三十').replace(/卌/g,'四十');if(!s||!/^[0-9零〇一二两三四五六七八九十百千万]+$/.test(s))return;
 let total=0,section=0,number=0,hasNumber=false;
 for(const ch of s){if(ch in digits||/\d/.test(ch)){number=number*10+(ch in digits?digits[ch]:Number(ch));hasNumber=true;continue;}const unit=units[ch];if(unit===10000){section+=hasNumber?number:0;total+=(section||1)*unit;section=0;}else section+=(hasNumber?number:1)*unit;number=0;hasNumber=false;}
 return total+section+number;
}
function rank(name:string):[number,number]{const s=name.normalize('NFKC').trim();if(/^(?:序言|序章|序卷|序|前言|楔子|引子|prologue|preface)(?:$|[\s·：:｜_.-]|[\p{Script=Han}])/iu.test(s))return [-1,0];if(/^(?:后记|尾声|终章|终卷|跋|epilogue|afterword)(?:$|[\s·：:｜_.-]|[\p{Script=Han}])/iu.test(s))return [2,0];const ordinal=/^(?:第\s*)?([0-9零〇一二两三四五六七八九十百千万廿卅卌]+)(?:\s*[卷章节部回篇]|[\s·：:｜_.-]|$)/u.exec(s)||/^(?:卷|章|chapter|volume|vol\.?|part)\s*([0-9零〇一二两三四五六七八九十百千万廿卅卌]+)/iu.exec(s);const number=ordinal&&chineseOrdinal(ordinal[1]);return typeof number==='number'?[0,number]:[1,0];}
export function manuscriptCompare(a:string,b:string,sensitivity:Intl.CollatorOptions['sensitivity']='base'):number {const ar=rank(a),br=rank(b);return ar[0]-br[0]||ar[1]-br[1]||a.localeCompare(b,'zh-CN',{numeric:true,sensitivity});}
