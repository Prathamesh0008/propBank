import {handle} from '@/lib/server/http';
import {heroConfiguration,saveHeroConfiguration} from '@/lib/server/services/hero-banners';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export const GET=handle((request:Request)=>heroConfiguration(request,true),'Could not load Hero banners',true);
export const PUT=handle(saveHeroConfiguration,'Could not save Hero banners',true);
