import {handle} from '@/lib/server/http';
import {backfillProjectSortIndex} from '@/lib/server/services/project-sort-backfill';
export const runtime='nodejs';
export const POST=handle(backfillProjectSortIndex,'Could not inspect project sort index',true);
