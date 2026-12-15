import {handle} from '@/lib/server/http';
import {heroConfiguration} from '@/lib/server/services/hero-banners';
export const dynamic='force-dynamic';
export const GET=handle((request:Request)=>heroConfiguration(request),'Hero images unavailable',true);
