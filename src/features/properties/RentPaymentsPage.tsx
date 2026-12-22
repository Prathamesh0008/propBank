"use client";
import {useEffect} from 'react';
import {useParams,useRouter,useSearchParams} from 'next/navigation';
import Link from 'next/link';
/** Retain old notification/bookmark URLs without exposing the retired workflow. */
export default function RentPaymentsPage(){const {propertyId}=useParams<{propertyId:string}>(),router=useRouter(),params=useSearchParams();const tenancy=params.get('tenancyId')||'',destination='/manage-property?paymentHistory='+encodeURIComponent(propertyId)+(tenancy?'&tenancyId='+encodeURIComponent(tenancy):'');useEffect(()=>{router.replace(destination);},[router,destination]);return <main className="p-6"><Link href={destination}>Open Payment History</Link></main>;}
