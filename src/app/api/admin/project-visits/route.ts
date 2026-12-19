import {handle} from '@/lib/server/http';
import {scheduleProjectVisit} from '@/lib/server/services/visits';
export const dynamic='force-dynamic';
export const POST=handle(scheduleProjectVisit,'Could not schedule project visit',true);
