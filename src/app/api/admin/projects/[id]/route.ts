import {handle} from '@/lib/server/http';
import {getProjectDraft,updateProjectDraft} from '@/lib/server/services/new-project-drafts';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export const GET=handle(async(request:Request,context:Context)=>getProjectDraft(request,(await context.params).id),'Could not load project',true);
export const PUT=handle(async(request:Request,context:Context)=>updateProjectDraft(request,(await context.params).id),'Could not update project',true);
