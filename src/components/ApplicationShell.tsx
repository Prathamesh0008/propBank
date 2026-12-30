"use client";

import {useEffect,useRef,type ReactNode} from 'react';
import {usePathname,useRouter} from 'next/navigation';
import {useAuth} from '@/contexts/AuthContext';
import FormValidationFeedback from '@/components/FormValidationFeedback';
import SiteHeader from '@/features/navbar/SiteHeader';
import PublicMain from '@/features/brand/PublicMain';
import SiteFooter from '@/features/footer/SiteFooter';
import DemoFormAutofill from '@/components/DemoFormAutofill';

const loading=<main className="flex min-h-screen items-center justify-center bg-[#f8f6f0] text-sm text-slate-600" role="status" aria-live="polite">Preparing your account…</main>;

export default function ApplicationShell({children}:{children:ReactNode}){
  const {loading:authLoading,profileStatus,profileRole}=useAuth(),pathname=usePathname(),router=useRouter(),redirecting=useRef(''),adminRedirecting=useRef(false);
  const checking=authLoading||profileStatus==='checking',completionRequired=profileStatus==='incomplete'||profileStatus==='unverified',authRoute=pathname==='/auth';
  const isAdmin=profileStatus==='complete'&&profileRole==='admin';
  const adminWorkspaceRoute=pathname==='/my-account'||pathname==='/admin'||pathname.startsWith('/admin/');

  useEffect(()=>{
    if(checking||!completionRequired||authRoute)return;
    const intended=typeof window==='undefined'?pathname:`${window.location.pathname}${window.location.search}${window.location.hash}`;
    const target=`/auth?mode=complete&next=${encodeURIComponent(intended)}`;
    if(redirecting.current===target)return;
    redirecting.current=target;router.replace(target);
  },[checking,completionRequired,authRoute,pathname,router]);
  useEffect(()=>{if(!completionRequired||authRoute)redirecting.current='';},[completionRequired,authRoute]);
  useEffect(()=>{
    if(checking||!isAdmin||adminWorkspaceRoute){adminRedirecting.current=false;return;}
    if(adminRedirecting.current)return;
    adminRedirecting.current=true;router.replace('/admin');
  },[checking,isAdmin,adminWorkspaceRoute,router]);

  // Keep the auth subtree mounted through token/profile transitions so an
  // in-flight sign-in or onboarding form cannot be reset by the global gate.
  if(authRoute){
    if(isAdmin)return loading;
    return <div className="flex min-h-screen flex-col bg-[#f8f6f0]"><FormValidationFeedback/>{!checking&&!completionRequired&&<SiteHeader/>}<PublicMain key="auth-content">{children}</PublicMain>{!checking&&!completionRequired&&<SiteFooter/>}</div>;
  }
  if(checking)return loading;
  if(isAdmin&&!adminWorkspaceRoute)return loading;
  if(completionRequired){
    if(!authRoute)return loading;
    return <div className="min-h-screen bg-[#f8f6f0]">{children}</div>;
  }
  if(isAdmin)return <div className="min-h-screen"><FormValidationFeedback/>{pathname==='/my-account'&&<SiteHeader adminMode/>}{children}</div>;
  return <div className="flex min-h-screen flex-col"><FormValidationFeedback/><SiteHeader/><PublicMain>{children}</PublicMain><SiteFooter/>{process.env.NODE_ENV==='development'&&<DemoFormAutofill/>}</div>;
}
