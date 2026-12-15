import {handle} from '@/lib/server/http';
import {uploadHeroImage} from '@/lib/server/services/hero-banners';
export const runtime='nodejs';
export const POST=handle(uploadHeroImage,'Could not upload Hero image',true);
