import {handle} from '@/lib/server/http';
import {deliverProjectMedia} from '@/lib/server/services/project-media';
type Context={params:Promise<{id:string;assetId:string}>};
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const GET=handle(async(request:Request,context:Context)=>{const {id,assetId}=await context.params;return deliverProjectMedia(request,id,assetId);},'Media unavailable',true);
