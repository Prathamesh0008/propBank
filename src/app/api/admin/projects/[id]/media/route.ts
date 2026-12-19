import {handle} from '@/lib/server/http';
import {uploadProjectMedia} from '@/lib/server/services/project-media';
type Context={params:Promise<{id:string}>};
export const runtime='nodejs';
export const POST=handle(async(request:Request,context:Context)=>uploadProjectMedia(request,(await context.params).id),'Could not upload project media',true);
