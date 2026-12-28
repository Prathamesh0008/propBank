import {handle, OPTIONS, unsupported} from '@/lib/server/http';
import {getEnquiry,updateEnquiry} from '@/lib/server/services/enquiries';
export const runtime='nodejs';
export {OPTIONS};
export const PATCH=handle(async(request:Request,context:{params:Promise<{id:string}>})=>updateEnquiry(request,(await context.params).id));
export const GET=handle(async(request:Request,context:{params:Promise<{id:string}>})=>getEnquiry(request,(await context.params).id));
export const POST=unsupported, PUT=unsupported, DELETE=unsupported, HEAD=unsupported;
