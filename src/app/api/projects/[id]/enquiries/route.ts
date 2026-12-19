import {handle} from '@/lib/server/http';
import {enquireProject} from '@/lib/server/services/project-enquiries';
type Context={params:Promise<{id:string}>};
export const dynamic='force-dynamic';
export const POST=handle(async(request:Request,context:Context)=>enquireProject(request,(await context.params).id),'Could not submit enquiry',true);
