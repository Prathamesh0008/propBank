import {handle} from '@/lib/server/http';
import {listProjectDrafts,createProjectDraft} from '@/lib/server/services/new-project-drafts';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const GET=handle(listProjectDrafts,'Could not load projects',true);
export const POST=handle(createProjectDraft,'Could not create project',true);
