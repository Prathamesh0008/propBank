import {handle} from '@/lib/server/http';
import {contactPropertyOwner} from '@/lib/server/services/enquiries';
export const runtime='nodejs';
export const POST=handle(async(request:Request,context:{params:Promise<{id:string}>})=>contactPropertyOwner(request,(await context.params).id),'Could not submit enquiry',true);
