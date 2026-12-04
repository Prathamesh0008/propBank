"use client";

import {useEffect,useState} from 'react';
import {ArrowLeft,FileText,Loader2} from 'lucide-react';
import {useParams,useNavigate} from '@/lib/navigation';
import {apiFetch} from '@/lib/api-client';
import {API_BASE_URL} from '../../utils/config';
import {Button} from '@/ui/button';
import {Card,CardHeader,CardTitle,CardDescription,CardContent} from '@/ui/card';
import {inspectionReturnPath} from '@/lib/inspection-report-policy';
import InspectionReportList from './InspectionReportList';
import {useInspectionReportForm} from './useInspectionReportForm';

/** Compatibility page for historical inspection links; the form itself is shared. */
export default function InspectionReport(){
  const {propertyId}=useParams();
  const navigate=useNavigate();
  const [property,setProperty]=useState<any>(null),[loading,setLoading]=useState(true);
  const inspection=useInspectionReportForm({propertyId:String(propertyId||''),onAuthenticationRequired:()=>navigate('/auth'),onSuccess:()=>navigate(inspectionReturnPath(String(propertyId),typeof window==='undefined'?'':window.location.search))});
  useEffect(()=>{
    let current=true;
    if(!propertyId){setLoading(false);return;}
    void apiFetch(`${API_BASE_URL}/properties/${propertyId}`).then(async response=>{
      if(!response.ok)return;
      const data=await response.json();if(current&&data.success)setProperty(data.property);
    }).catch(()=>{}).finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[propertyId]);
  const back=()=>{const search=typeof window==='undefined'?'':window.location.search;new URLSearchParams(search).get('from')==='documents'?navigate(inspectionReturnPath(String(propertyId),search)):navigate(-1);};
  if(loading)return <div className="container mx-auto px-4 py-8"><div className="flex items-center justify-center min-h-[400px]"><Loader2 className="h-8 w-8 animate-spin"/></div></div>;
  return <>
    <title>Submit Inspection Report | PropBank</title>
    <div className="container mx-auto px-4 py-8 max-w-5xl">
      <Button variant="ghost" onClick={back} className="mb-6"><ArrowLeft className="h-4 w-4 mr-2"/>Back</Button>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5"/>Submit Inspection Report</CardTitle><CardDescription>{property&&`Property: ${property.title||property.id}`}</CardDescription></CardHeader>
        <CardContent><form onSubmit={inspection.handleSubmit} className="space-y-6">
          {inspection.fields}
          <div className="flex gap-4"><Button type="submit" disabled={inspection.submitting} className="flex-1">{inspection.submitting?'Submitting...':'Submit Report'}</Button><Button type="button" variant="outline" onClick={back} disabled={inspection.submitting}>Cancel</Button></div>
        </form></CardContent>
      </Card>
      {propertyId&&inspection.user&&<InspectionReportList propertyId={String(propertyId)}/>}
    </div>
  </>;
}
