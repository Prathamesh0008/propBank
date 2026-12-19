import {handle} from '@/lib/server/http';
import {getPublicProject} from '@/lib/server/services/public-projects';
type Context={params:Promise<{id:string}>};
export const dynamic='force-dynamic';
export const GET=handle(async(request:Request,context:Context)=>getPublicProject(request,(await context.params).id),'Could not load project',true);
