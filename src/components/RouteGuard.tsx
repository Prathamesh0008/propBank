"use client";

import { apiFetch } from '@/lib/api-client';

import { useEffect, useState, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { API_BASE_URL } from "@/utils/config";
import { useToast } from "@/hooks/use-toast";

export default function RouteGuard({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { user, loading, profileStatus, profileError, fileAccess, refreshProfile, signOut } = useAuth();
  const uid=user?.uid;
  const router = useRouter();
  const { toast } = useToast();
  const redirecting=useRef('');
  const routerRef=useRef(router);
  const [adminError,setAdminError]=useState(''),[adminAttempt,setAdminAttempt]=useState(0);
  const [verifiedUid, setVerifiedUid] = useState<string | null>(null);
  const verifiedUidRef=useRef<string|null>(null);
  const verifiedAttemptRef=useRef<number>(-1);
  useEffect(()=>{routerRef.current=router;},[router]);
  useEffect(() => {
    if (loading) return;
    if (profileStatus === 'unavailable'||profileStatus==='checking'||profileStatus==='incomplete'||profileStatus==='unverified') return;
    if (!uid) {
      verifiedUidRef.current=null;
      verifiedAttemptRef.current=-1;
      setVerifiedUid(null);
      const intended=`${window.location.pathname}${window.location.search}${window.location.hash}`;
      const target=`/auth?next=${encodeURIComponent(intended)}`;
      if(redirecting.current!==target){redirecting.current=target;routerRef.current.replace(target);}
      return;
    }
    redirecting.current='';
    if (!admin) {
      verifiedUidRef.current=null;
      verifiedAttemptRef.current=-1;
      setVerifiedUid(null);
      return;
    }
    if(verifiedUidRef.current===uid&&verifiedAttemptRef.current===adminAttempt){
      if(verifiedUid!==uid)setVerifiedUid(uid);
      return;
    }
    const controller = new AbortController();
    if(verifiedUidRef.current!==uid){verifiedUidRef.current=null;setVerifiedUid(null);}
    setAdminError('');
    void apiFetch(`${API_BASE_URL}/users/${uid}?summary=true`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error([401,403].includes(response.status)?"Access denied":"Unable to verify administrative access. Please retry.");
        const data = await response.json();
        if (data.user?.role !== "admin") throw new Error("Access denied");
        if(!controller.signal.aborted){verifiedUidRef.current=uid;verifiedAttemptRef.current=adminAttempt;setVerifiedUid(uid);}
      }).catch(error => {
        if (controller.signal.aborted) return;
        if(error instanceof Error&&error.message==="Access denied"){
          verifiedUidRef.current=null;verifiedAttemptRef.current=-1;setVerifiedUid(null);
          toast({ title: "Access Denied", description: "You do not have administrative privileges.", variant: "destructive" });
          routerRef.current.replace("/");
          return;
        }
        if(verifiedUidRef.current===uid){
          toast({title:"Admin access verification delayed",description:"Your previously verified Admin session remains active. Retry if an Admin action fails.",variant:"destructive"});
          return;
        }
        setAdminError("Unable to verify administrative access. Please retry.");
      });
    return () => controller.abort();
  }, [uid, loading, profileStatus, admin, adminAttempt, toast, verifiedUid]);
  const verifiedAdminSession=!!(admin&&user&&verifiedUid===user.uid&&['complete','checking'].includes(profileStatus));
  if (!loading && profileStatus === 'unavailable') return (
    <main className="flex min-h-[70vh] items-center justify-center px-4">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-semibold">Unable to load your account</h1>
        <p className="mt-3 text-sm text-muted-foreground">{profileError || 'Unable to load your account right now. Please try again.'}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" className="min-h-11 bg-primary px-5 text-primary-foreground" onClick={()=>void refreshProfile()}>Retry</button>
          <button type="button" className="min-h-11 border px-5" onClick={()=>void signOut().catch(()=>{})}>Sign Out / Switch Account</button>
        </div>
      </div>
    </main>
  );
  if(!loading&&user&&admin&&adminError&&!verifiedAdminSession)return <main className="flex min-h-screen items-center justify-center"><div role="alert"><p>{adminError}</p><button type="button" onClick={()=>setAdminAttempt(value=>value+1)}>Retry</button></div></main>;
  if ((loading&&!verifiedAdminSession) || !user || (admin&&!verifiedAdminSession)) return (
    <div className="flex items-center justify-center min-h-screen"><div className="text-center">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-4" />
      <p>{loading&&['preparing','retrying'].includes(fileAccess?.phase)?fileAccess.message:admin ? "Verifying admin access..." : "Loading..."}</p>
    </div></div>
  );
  return children;
}
