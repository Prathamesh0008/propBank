/** Accept only same-site page destinations; never redirect back into auth or an API. */
const hasUnsafeCharacter=(text:string,spaceUnsafe:boolean)=>[...text].some(char=>char==='\\'||char.charCodeAt(0)<=(spaceUnsafe?32:31)||char.charCodeAt(0)===127);
export function safeAuthNext(value:unknown):string {
 if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//'))return '';
 try {
  let decoded=value;
  for(let i=0;i<6;i++){let next:string;try{next=decodeURIComponent(decoded);}catch{if(i===0)return '';break;}if(next===decoded)break;decoded=next;if(i===5)return '';}
  if(!decoded.startsWith('/')||decoded.startsWith('//')||hasUnsafeCharacter(decoded.split(/[?#]/)[0],true)||hasUnsafeCharacter(decoded,false))return '';
  const url=new URL(value,'https://propbank.invalid');
  if(url.origin!=='https://propbank.invalid'||/^\/(auth|api)(\/|$)/i.test(new URL(decoded,'https://propbank.invalid').pathname))return '';
  return url.pathname+url.search+url.hash;
 }catch{return '';}
}
export function authDestination(next:unknown,role?:string):string {
 if(role==='admin')return '/admin';
 return safeAuthNext(next)||'/';
}
