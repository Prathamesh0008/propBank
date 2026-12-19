import {handle} from '@/lib/server/http';
import {searchProjects} from '@/lib/server/services/public-projects';
export const dynamic='force-dynamic';
export const GET=handle(searchProjects,'Could not load projects',true);
