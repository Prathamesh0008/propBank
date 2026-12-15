"use client";
import {useNavigate} from '@/lib/navigation';
import {useQuery} from '@tanstack/react-query';
import {useDataRefresh} from '@/lib/data-refresh';
import type {PublicHeroSlide} from '@/lib/hero-banners';
import HeroImageCarousel from './HeroImageCarousel';
export default function ManagedHeroCarousel({bannerImages=[]}:{bannerImages?:string[]}){
 const navigate=useNavigate();
 const query=useQuery<{configured:boolean;slides:PublicHeroSlide[]}>({queryKey:['publicHeroBanners'],queryFn:async({signal})=>{const response=await fetch('/api/hero-banners',{signal,cache:'no-store',credentials:'omit'});if(!response.ok)throw Error('Hero images unavailable');return response.json();},staleTime:30000,refetchInterval:60000,refetchOnWindowFocus:'always',retry:false});
 useDataRefresh(['settings','properties'],()=>{void query.refetch();});
 // Never retain clickable destinations after a failed configuration refresh.
 return <HeroImageCarousel onOpen={async(event,slide)=>{if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();const refreshed=await query.refetch();if(!refreshed.isError){const current=refreshed.data?.slides.find(row=>row.id===slide.id&&row.imageUrl===slide.imageUrl&&row.href===slide.href);if(current?.href)navigate(current.href);}}} bannerImages={bannerImages} slides={!query.isError&&query.data?.configured?query.data.slides:undefined}/>;
}
