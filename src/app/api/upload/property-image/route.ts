import {handle} from '@/lib/server/http';
import {startPropertyImageUpload,completePropertyImageUpload} from '@/lib/server/services/property-image-direct';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const POST=handle(startPropertyImageUpload,'Unable to start image upload',true);
export const PATCH=handle(completePropertyImageUpload,'Unable to verify image upload',true);
