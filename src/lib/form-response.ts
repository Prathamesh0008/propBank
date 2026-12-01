export type FormFailureKind='validation'|'authentication'|'permission'|'conflict'|'network'|'server'|'unexpected';
export class FormRequestError extends Error {
  constructor(message:string,public readonly kind:FormFailureKind,public readonly fields:Record<string,string>={},public readonly status=0){super(message);}
}
/** Decode once. A plain validation response must never become a JSON parser error. */
export async function readFormResponse<T=Record<string,any>>(response:Response):Promise<T>{
  const text=await response.text();let data:Record<string,any>|undefined;
  try{const value=JSON.parse(text);if(value&&typeof value==='object'&&!Array.isArray(value))data=value;}catch{/* Legacy endpoints can return text. */}
  if(response.ok&&data&&data.success!==false)return data as T;
  const status=response.status;
  const kind:FormFailureKind=status===401?'authentication':status===403?'permission':status===409?'conflict':status===400||status===422?'validation':status>=500?'server':'unexpected';
  const defaults={authentication:'Please sign in again before saving.',permission:'You do not have permission to perform this action.',conflict:'This record changed. Review the latest version before saving; your entered values are retained.',validation:'Please review the form fields.',server:'The server could not complete this request. Please try again.',unexpected:'The server returned an unexpected response. Please try again.',network:'Unable to connect. Check your connection and try again.'};
  const fields:Record<string,string>={};
  if(kind==='validation'&&data?.fieldErrors&&typeof data.fieldErrors==='object')for(const [key,value]of Object.entries(data.fieldErrors))if(/^[a-zA-Z][\w.\[\]-]{0,180}$/.test(key)&&typeof value==='string'&&value.length<=500&&!/[<>]/.test(value))fields[key]=value;
  const legacy=kind==='validation'&&text.trim().match(/^(rentSchedule(?:Version)?|monthlyRent|paymentDueDate|leaseStartDate|leaseEndDate|Previous address):\s*([^<>\n]{1,400})$/);
  if(legacy)fields[legacy[1]==='Previous address'?'previousAddressStructured':legacy[1]]=legacy[2];
  const safeMessage=status<500&&typeof data?.message==='string'&&data.message.length<=500&&!/[<>]|SyntaxError|stack trace|Unexpected token/i.test(data.message)?data.message:legacy?legacy[0]:defaults[kind];
  throw new FormRequestError(safeMessage,kind,fields,status);
}
