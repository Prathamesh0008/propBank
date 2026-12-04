"use client";
import {formatDisplayDateTime, formatDisplayDate} from '@/lib/date-format';

import {mergeWorkspaceEntries,workspaceReferences,updateWorkspaceEntry} from '@/lib/document-workspace-view';
import {DOCUMENT_UPLOAD_OPTIONS,RECEIPT_UPLOAD_OPTIONS,documentUploadType,documentTypeLabel,documentCategory} from '@/lib/property-documents';
import styles from "./DocumentWorkspace.module.css";
import {useInspectionReportForm} from "./useInspectionReportForm";

import { apiFetch } from '@/lib/api-client';
import {useAuth} from '@/contexts/AuthContext';

import { useParams, useNavigate, useLocation } from "@/lib/navigation";
import { ArrowLeft, FileText, Loader2, Upload, X, Eye, Plus, Trash2 } from "lucide-react";
import { Button } from "@/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/ui/card";
import { Input } from "@/ui/input";
import { Label } from "@/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/ui/select";
import { Textarea } from "@/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useState, useEffect, useRef } from "react";
import AmountInWords from '@/components/AmountInWords';
import {useDataRefresh} from '@/lib/data-refresh';
import {SUPPORTING_DOCUMENT_MIME_TYPES,SUPPORTING_DOCUMENT_TYPES,uploadSupportingDocument,type SupportingDocumentType} from '@/lib/supporting-documents';
import { auth } from "../../firebase";
import { User, onAuthStateChanged } from "firebase/auth";
import { API_BASE_URL } from "../../utils/config";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/ui/dialog";

interface Document {
  id: string;fileKey?:string;references?:Record<string,any>[];entryKind?:string;report?:string;keysDetails?:string;otherDetails?:string;
  accessLabel?:string;source?:string;sharingScope?:string;tenancyId?:string;uploaderRole?:string;userName?:string;canManage?:boolean;canDelete?:boolean;archived?:boolean;updatedAt?:string;workflowPath?:string;documentHistory?:{action:string;at:string}[];
  documentName: string;
  documentType: string;
  fileUrl: string;
  contentType?:string;
  description?: string;
  createdAt: string;
  userId?: string;
  status?: string;
  financialYear?: string;
  period?: string;
  amount?: string;
  receiptDate?: string;
  adminComment?: string;
  statusHistory?: {status:string;comment:string;at:string}[];
}

const SUPPORTING_TYPES=Object.keys(SUPPORTING_DOCUMENT_TYPES);

const AttachDocuments = () => {
  const {fileAccess,retryFileAccess}=useAuth();
  const [capabilities,setCapabilities]=useState<{canUpload:boolean;canCreateInspection:boolean;role:string;scopes:string[];tenancies:{id:string;label:string}[]}|null>(null);
  const [sharingScope,setSharingScope]=useState(''),[tenancyId,setTenancyId]=useState('');
  const location=useLocation();
  const [category,setCategory]=useState(()=>{const params=new URLSearchParams(location.search);return params.get('type')?documentCategory(params.get('type')!):params.get('supporting')==='1'?'Supporting Documents':'';}),[documentSearch,setDocumentSearch]=useState(''),[nextCursor,setNextCursor]=useState<string|null>(null),[loadingMore,setLoadingMore]=useState(false);
  const [fileName,setFileName]=useState('');
  const [previewFailed,setPreviewFailed]=useState(false),[previewRevision,setPreviewRevision]=useState(0);
  const { propertyId } = useParams();
  const reportType=new URLSearchParams(location.search).get("type")||"";
  const supportingMode=new URLSearchParams(location.search).get("supporting")==="1";
  const metadataDrafts=useRef<Record<string,{financialYear:string;period:string;amount:string;receiptDate:string}>>({});
  const [metadata,setMetadata]=useState({financialYear:"",period:"",amount:"",receiptDate:""});
  const [fieldErrors,setFieldErrors]=useState<Record<string,string>>({});
  const [reviewDraft,setReviewDraft]=useState<Record<string,{status:string;comment:string}>>({});
  const [loadError,setLoadError]=useState("");
  const [uploadError,setUploadError]=useState("");
  const navigate = useNavigate();
  const { toast } = useToast();

  const [user, setUser] = useState<User | null>(null);
  const [property, setProperty] = useState<any>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [viewingDocument, setViewingDocument] = useState<Document | null>(null);
  useEffect(()=>setPreviewFailed(false),[viewingDocument?.id,fileAccess.revision]);

  // Form state
  const [documentName, setDocumentName] = useState<string>("");
  const [documentType, setDocumentType] = useState<string>(reportType||(supportingMode?'rental_agreement':''));
  const receiptChoice=useRef(documentUploadType(reportType)==='Receipt'?reportType:'Receipt');
  const [fileUrl, setFileUrl] = useState<string>("");
  const [selectedFile,setSelectedFile]=useState<File|null>(null);
  const [documentRequestKey,setDocumentRequestKey]=useState(()=>crypto.randomUUID());
  const [description, setDescription] = useState<string>("");
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [inspectionBusy,setInspectionBusy]=useState(false),[inspectionDirty,setInspectionDirty]=useState(false);
  const inspectionSubmission=useRef(false);
  const setInspectionWorking=(busy:boolean)=>{inspectionSubmission.current=busy;setInspectionBusy(busy);};
  const closeUpload=()=>{if(submission.current||inspectionSubmission.current)return;if((inspectionDirty||fileUrl||documentName||description||Object.values(metadata).some(Boolean))&&!window.confirm('Close without saving this document?'))return;setShowAddForm(false);};
  const inspectionSaved=()=>{if(inspectionGeneration!==loadGeneration.current)return;const generation=inspectionGeneration;setShowAddForm(false);setDocumentType('');setInspectionDirty(false);void apiFetch(`${API_BASE_URL}/documents/property/${encodeURIComponent(String(propertyId))}?workspace=1`).then(async response=>{const data=await response.json();if(generation!==loadGeneration.current)return;if(!response.ok||!data.success){setLoadError('Report saved. Refresh Documents to see the latest records.');return;}setDocuments(mergeWorkspaceEntries([],data.documents||[]));setNextCursor(data.nextCursor||null);if(data.capabilities)setCapabilities(data.capabilities);}).catch(()=>{if(generation===loadGeneration.current)setLoadError('Report saved. Refresh Documents to see the latest records.');});};

  const [selectedRecordId,setSelectedRecordId]=useState('');
  const isSupportingUpload=SUPPORTING_TYPES.includes(documentType);
  const visibleDocuments=documents.map(doc=>{const references=workspaceReferences(doc),selected=references.find(ref=>ref.id===selectedRecordId)||references.find(ref=>category&&documentCategory(ref.documentType)===category)||doc;return {...doc,...selected,references} as Document;}).filter(doc=>workspaceReferences(doc).some(ref=>(!category||(category==='Supporting Documents'?SUPPORTING_TYPES.includes(ref.documentType):documentCategory(ref.documentType)===category))&&(!documentSearch||String(ref.documentName||'').toLowerCase().includes(documentSearch.toLowerCase()))));
  const categories=[...new Set(['Agreements','Inspection Reports','TDS Reports','Bills & Receipts','Other Documents',...documents.flatMap(doc=>workspaceReferences(doc).map(ref=>documentCategory(ref.documentType))),...(supportingMode?['Supporting Documents']:[])])];
  const openedDocumentTarget=useRef('');
  useEffect(()=>{const target=new URLSearchParams(location.search).get('document'),key=`${user?.uid}:${propertyId}:${target}`;if(!user||!capabilities||!target||openedDocumentTarget.current===key||! /^[A-Za-z0-9_-]{1,128}$/.test(target))return;openedDocumentTarget.current=key;const found=documents.find(doc=>doc.id===target);if(found){setViewingDocument(found);return;}const generation=loadGeneration.current;void apiFetch(`${API_BASE_URL}/documents/${encodeURIComponent(target)}`).then(async response=>{const data=await response.json();if(generation!==loadGeneration.current)return;if(!response.ok||!data.success||data.document?.propertyId!==propertyId){setLoadError('This document is unavailable or is not accessible to your account.');return;}setViewingDocument(data.document);}).catch(()=>{if(generation===loadGeneration.current)setLoadError('The requested document could not be opened.');});},[documents,location.search,capabilities,user,propertyId]);
  const changeStoredDocumentType=(value:string)=>{
    if(submission.current||inspectionSubmission.current||value==='inspection_report'&&!capabilities?.canCreateInspection)return;
    metadataDrafts.current[documentType]=metadata;
    if(documentUploadType(value)==='Receipt')receiptChoice.current=value;
    setDocumentType(value);setMetadata(metadataDrafts.current[value]||{financialYear:'',period:'',amount:'',receiptDate:''});
    setFieldErrors(previous=>({...previous,documentType:'',amount:''}));setUploadError('');
  };
  const changeDocumentChoice=(value:string)=>{
    if(!DOCUMENT_UPLOAD_OPTIONS.some(option=>option.value===value))return;
    changeStoredDocumentType(documentUploadType(documentType)===value?documentType:value==='Receipt'?receiptChoice.current:value);
  };
  const loadGeneration=useRef(0);
  const inspectionGeneration=loadGeneration.current;
  const formAccount=useRef('');
  const submission=useRef(false),documentOperations=useRef(new Set<string>());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inspection=useInspectionReportForm({propertyId:String(propertyId||''),onSuccess:inspectionSaved,onBusyChange:setInspectionWorking,onDirtyChange:setInspectionDirty});
  useDataRefresh(['documents','inspections','services','tenants','relationships'],()=>{if(!propertyId||!user||submission.current||inspectionSubmission.current||documentOperations.current.size)return;const generation=loadGeneration.current;void apiFetch(`${API_BASE_URL}/documents/property/${encodeURIComponent(String(propertyId))}?workspace=1`).then(async response=>{if(!response.ok||generation!==loadGeneration.current)return;const data=await response.json();if(data.success&&generation===loadGeneration.current){setDocuments(mergeWorkspaceEntries([],data.documents||[]));setNextCursor(data.nextCursor||null);if(data.capabilities)setCapabilities(data.capabilities);}}).catch(()=>{});});

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      const nextUID=currentUser?.uid||'';if(formAccount.current&&formAccount.current!==nextUID){setFileUrl('');setSelectedFile(null);setFileName('');setDocumentName('');setDescription('');setMetadata({financialYear:'',period:'',amount:'',receiptDate:''});setSharingScope('');setTenancyId('');setViewingDocument(null);setShowAddForm(false);metadataDrafts.current={};receiptChoice.current='Receipt';setInspectionDirty(false);}formAccount.current=nextUID;
      setUser(currentUser);
      if (!currentUser) {
        toast({
          title: "Login Required",
          description: "Please login to manage documents",
          variant: "destructive"
        });
        navigate("/auth");
        return;
      }
    });
    return () => unsubscribe();
  }, [navigate, toast]);

  useEffect(() => {
    const generation=++loadGeneration.current,controller=new AbortController();
    setDocuments([]);setProperty(null);setCapabilities(null);setLoadError('');setNextCursor(null);setLoadingMore(false);
    if(user&&propertyId)setLoading(true);
    const fetchData = async () => {
      if (!propertyId) {
        setLoading(false);
        return;
      }

      try {
        // Fetch property
        const propertyResponse = await apiFetch(`${API_BASE_URL}/properties/${propertyId}`,{signal:controller.signal});
        if(!propertyResponse.ok)throw new Error("Could not load property. Check your access and try again.");
        if (propertyResponse.ok) {
          const propertyData = await propertyResponse.json();
          if (generation===loadGeneration.current&&propertyData.success && propertyData.property) {
            setProperty(propertyData.property);
          }
        }

        // Fetch documents
        const documentsResponse = await apiFetch(`${API_BASE_URL}/documents/property/${encodeURIComponent(String(propertyId))}?workspace=1`,{signal:controller.signal});
        if(!documentsResponse.ok)throw new Error("Could not load documents. Check your access and try again.");
        if (documentsResponse.ok) {
          const documentsData = await documentsResponse.json();
          if (generation===loadGeneration.current&&documentsData.success) {
            setDocuments(mergeWorkspaceEntries([],documentsData.documents||[]));setNextCursor(documentsData.nextCursor||null);setCapabilities(documentsData.capabilities);
            const choices=documentsData.capabilities;setSharingScope(current=>current||(choices?.role==='Tenant'?(choices.tenancies.length?'tenancy':'private'):'property'));setTenancyId(current=>current||choices?.tenancies?.[0]?.id||'');
          }
        }
      } catch (error) { if(generation===loadGeneration.current&&!controller.signal.aborted)setLoadError(error instanceof Error?error.message:"Could not load documents"); } finally {
        if(generation===loadGeneration.current)setLoading(false);
      }
    };

    if (propertyId && user) {
      fetchData();
    } else if (propertyId) {
      setLoading(false);
    }
    return()=>{loadGeneration.current++;controller.abort();};
  }, [propertyId, user]);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Check file size (limit to 5MB to avoid connection issues)
    const maxSize = 5 * 1024 * 1024; // 5MB
    if (file.size > maxSize) {
      toast({
        title: "File Too Large",
        description: "Please upload a file smaller than 5MB",
        variant: "destructive"
      });
      return;
    }

    if (![...SUPPORTING_DOCUMENT_MIME_TYPES,...(isSupportingUpload?[]:['image/gif'])].includes(file.type)) {
      toast({
        title: "Invalid File",
        description: "Please upload an image or PDF file",
        variant: "destructive"
      });
      return;
    }

    setFileName(file.name.slice(0,150));
    setSelectedFile(file);

    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;

      setFileUrl(result);
    };
    reader.onerror = () => {
      toast({
        title: "File Read Error",
        description: "Failed to read the file. Please try again.",
        variant: "destructive"
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(submission.current||inspectionSubmission.current||documentType==='inspection_report')return;
    setUploadError('');

    if (!user) {
      toast({
        title: "Login Required",
        description: "Please login to upload documents",
        variant: "destructive"
      });
      navigate("/auth");
      return;
    }

    const nextErrors:Record<string,string>={};
    if(documentName.trim().length>150)nextErrors.documentName='Document name must be 150 characters or fewer.';
    if(!documentType)nextErrors.documentType='Choose a document type.';
    if(!fileUrl)nextErrors.file='Choose an image or PDF.';
    if(!sharingScope||sharingScope==='tenancy'&&!tenancyId)nextErrors.sharingScope='Choose who can access this document.';
    if(description.length>1000)nextErrors.description='Description must be 1000 characters or fewer.';
    if(["tds_report","payment_receipt"].includes(documentType)&&metadata.amount&&(Number(metadata.amount)<0||!Number.isFinite(Number(metadata.amount))))nextErrors.amount='Enter a valid non-negative amount.';
    setFieldErrors(nextErrors);if(Object.keys(nextErrors).length)return;

    const uploadGeneration=loadGeneration.current;submission.current=true;setSubmitting(true);
    try {
      // Check file size before sending (base64 is ~33% larger than original)
      const base64Size = fileUrl.length;
      const estimatedOriginalSize = selectedFile?.size ?? base64Size * 0.75; // Approximate original size

      if (estimatedOriginalSize > 5 * 1024 * 1024) { // 5MB limit
        toast({
          title: "File Too Large",
          description: `File size is ${Math.round(estimatedOriginalSize / 1024 / 1024 * 10) / 10}MB. Please upload a file smaller than 5MB.`,
          variant: "destructive"
        });
        setSubmitting(false);
        return;
      }

      const applicableMetadata=["tds_report","payment_receipt"].includes(documentType)?metadata:{};
      const requestBody = {
        propertyId: propertyId || '',
        documentName: documentName.trim()||fileName,
        documentType: documentType,
        fileUrl: fileUrl,
        description: description.trim(),
        sharingScope,tenancyId:sharingScope==='tenancy'?tenancyId:'',
        ...applicableMetadata,
        idempotencyKey:documentRequestKey,
      };

      const response = isSupportingUpload&&selectedFile ? null : await apiFetch(`${API_BASE_URL}/documents`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': user.uid,
        },
        body: JSON.stringify(requestBody),
      });

      if (response&&!response.ok) {
        const errorData=await response.json().catch(()=>null) as {message?:string}|null;
        const safeMessage=response.status===400?errorData?.message:response.status===403?'You do not have permission to upload documents for this property.':response.status===413?'The selected file is too large.':'The document could not be uploaded. Please try again.';
        throw new Error(safeMessage||'The document could not be uploaded.');
      }

      let data;
      if(isSupportingUpload&&selectedFile)data={success:true,document:await uploadSupportingDocument(propertyId||'',selectedFile,documentType as SupportingDocumentType,documentRequestKey,{sharingScope,tenancyId:sharingScope==='tenancy'?tenancyId:'',documentName:documentName.trim()||fileName,description:description.trim()})};
      else {const responseText = await response!.text();try {data = JSON.parse(responseText);} catch {throw new Error('The document service returned an invalid response. Please try again.');}}

      if(uploadGeneration!==loadGeneration.current)return;
      if (data.success) {
        toast({
          title: "Document Uploaded",
          description: "Document has been uploaded successfully.",
        });
        // Reset form
        setDocumentName("");
        setDocumentType(reportType||(supportingMode?'rental_agreement':''));
        setFileUrl("");
        setSelectedFile(null);
        setDocumentRequestKey(crypto.randomUUID());
        delete metadataDrafts.current[documentType];
        setDescription("");
        setMetadata({financialYear:"",period:"",amount:"",receiptDate:""});
        setFieldErrors({});
        setShowAddForm(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        if(data.document)setDocuments(current=>mergeWorkspaceEntries([{...data.document,source:'documents',canManage:true,canDelete:true}],current));
      } else {
        throw new Error(data.message || 'Failed to upload document');
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to upload document. Please try again later.';
      setUploadError(errorMessage);
      toast({
        title: "Error",
        description: errorMessage,
        variant: "destructive"
      });
    } finally {
      submission.current=false;setSubmitting(false);
    }
  };

  const updateReview=async(doc:Document)=>{
    if(documentOperations.current.has(doc.id))return;
    const draft=reviewDraft[doc.id]||{status:doc.status||'submitted',comment:doc.adminComment||''};
    if(draft.comment.length>2000){setLoadError('Review comment must be 2000 characters or fewer.');return;}
    documentOperations.current.add(doc.id);
    try{
      const response=await apiFetch(`${API_BASE_URL}/documents/${doc.id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft)});
      if(!response.ok)throw new Error(response.status===403?'Administrator access is required.':'The document review could not be saved.');
      setDocuments(current=>updateWorkspaceEntry(current,doc.id,{status:draft.status,adminComment:draft.comment}));setLoadError('');
    }catch(error){setLoadError(error instanceof Error?error.message:'The document review could not be saved.');}finally{documentOperations.current.delete(doc.id);}
  };

  const loadMore=async()=>{if(!nextCursor||loadingMore)return;const generation=loadGeneration.current;setLoadingMore(true);try{const response=await apiFetch(`${API_BASE_URL}/documents/property/${encodeURIComponent(String(propertyId))}?workspace=1&cursor=${encodeURIComponent(nextCursor)}`);const data=await response.json();if(generation!==loadGeneration.current)return;if(!response.ok||!data.success)throw Error('More documents could not be loaded. Please retry.');setDocuments(current=>mergeWorkspaceEntries(current,data.documents||[]));setNextCursor(data.nextCursor||null);}catch(error){setLoadError(error instanceof Error?error.message:'Documents could not be loaded.');}finally{setLoadingMore(false);}};
  const downloadDocument=async(doc:Document)=>{const generation=loadGeneration.current;try{if(!doc.fileUrl.startsWith('/api/media/'))throw Error();const response=await apiFetch(doc.fileUrl.split('#')[0]);if(!response.ok)throw Error();const bytes=await response.blob();if(generation!==loadGeneration.current)return;const url=URL.createObjectURL(bytes),link=document.createElement('a');link.href=url;link.download=doc.documentName;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{setLoadError('This document could not be downloaded. Check your access and try again.');}};
  const renameDocument=async(doc:Document)=>{const name=window.prompt('Document name',doc.documentName);if(!name?.trim()||name===doc.documentName||documentOperations.current.has(doc.id))return;documentOperations.current.add(doc.id);try{const response=await apiFetch(`${API_BASE_URL}/documents/${doc.id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'rename',documentName:name.trim(),expectedUpdatedAt:doc.updatedAt})});if(!response.ok)throw Error();const data=await response.json();setDocuments(current=>updateWorkspaceEntry(current,doc.id,{...data.document,documentName:name.trim()}));}catch{setLoadError('The name could not be updated. Refresh and try again.');}finally{documentOperations.current.delete(doc.id);}};

  const handleDelete = async (documentId: string) => {
    if(documentOperations.current.has(documentId))return;
    if (!confirm("Archive this document? Its original file and history will be retained.")) {
      return;
    }

    documentOperations.current.add(documentId);
    try {
      const response = await apiFetch(`${API_BASE_URL}/documents/${documentId}`, {
        method: 'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'archive',expectedUpdatedAt:documents.find(doc=>doc.id===documentId)?.updatedAt}),
      });

      const data = await response.json();

      if (response.ok&&data.success) {
        toast({
          title: "Document Archived",
          description: data.warning || "The original file and history have been retained.",
        });
        setDocuments(current=>updateWorkspaceEntry(current,documentId,{...data.document,archived:true}));
      } else {
        throw new Error(data.message || 'Failed to delete document');
      }
    } catch (error) {
      toast({
        title: "Error",
        description: error instanceof Error?error.message:'Failed to delete document. Please try again later.',
        variant: "destructive"
      });
    }finally{documentOperations.current.delete(documentId);}
  };

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="flex items-center justify-center min-h-[400px]">
          <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
        </div>
      </div>
    );
  }

  return (
    <>
      <>
        <title>Documents | PropBank</title>
      </>
      <div className={`container mx-auto px-4 py-8 max-w-5xl ${styles.workspace}`}>
        <Button
          variant="ghost"
          onClick={() => navigate(-1)}
          className="mb-6"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back
        </Button>

        <Card className={styles.panel}>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5" />
                  Documents
                </CardTitle>
                <CardDescription className="mt-2">
                  {property && `Property: ${property.title || property.id}${property.unitNumber?' / '+property.unitNumber:''}`}
                </CardDescription>
              </div>
              <div className={styles.workspaceActions}>
              <Button disabled={!capabilities?.canUpload} onClick={() => setShowAddForm(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Upload Document
              </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {loadError && <p role="alert" className="text-destructive">{loadError}</p>}
            {reportType === "tds_report" && <p className="mb-4">TDS tracking records supplied amounts and documents. No tax computation is performed.</p>}
            {supportingMode && <p className="mb-4 text-sm text-muted-foreground">Upload rental evidence for administrator review. A document submission does not establish or transfer legal ownership.</p>}
            <div className={styles.toolbar}><label>Find document<Input value={documentSearch} onChange={event=>setDocumentSearch(event.target.value)} placeholder="Search documents"/></label>{categories.length>1&&<label>Category<select value={category} onChange={event=>setCategory(event.target.value)}><option value="">All Documents</option>{categories.map(value=><option key={value}>{value}</option>)}</select></label>}</div>
            {nextCursor&&<p className="text-sm text-muted-foreground">Showing loaded documents. Load more to browse remaining records.</p>}
            {visibleDocuments.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>No documents match this view.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {visibleDocuments.map((doc) => (
                  <Card key={doc.id} className={styles.documentRow}>
                    <CardContent className="pt-6">
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <h3 className="font-semibold text-lg">{doc.documentName}</h3>
                          <p className="text-sm text-muted-foreground mt-1">
                            {documentCategory(doc.documentType)} · {documentTypeLabel(doc.documentType)}
                          </p>
                          <p className="text-sm">Status: {doc.archived?"Archived":doc.status || "submitted"} · {doc.financialYear} {doc.period} {doc.amount && ` · Reported amount: ₹${doc.amount}`}</p>
                          {doc.adminComment && <p>Admin response: {doc.adminComment}</p>}
                          <details><summary>History</summary>{doc.documentHistory?.map((event,index)=><p key={`change-${index}`}>{event.action} · {formatDisplayDateTime(event.at)}</p>)}{doc.statusHistory?.map((event,index)=><p key={index}>{event.status} · {formatDisplayDateTime(event.at)} {event.comment}</p>)}</details>
                          {property?.userRole === "admin" && (!doc.source||doc.source==='documents') && <div className="mt-3 grid gap-2 sm:grid-cols-[12rem_1fr_auto]">
                            <Label className="sr-only" htmlFor={`review-status-${doc.id}`}>Review status</Label><select id={`review-status-${doc.id}`} className="h-10 rounded border px-2" value={reviewDraft[doc.id]?.status||doc.status||'submitted'} onChange={event=>setReviewDraft(current=>({...current,[doc.id]:{status:event.target.value,comment:current[doc.id]?.comment??doc.adminComment??''}}))}><option value="submitted">Submitted</option><option value="verified">Verified</option><option value="rejected">Rejected</option></select>
                            <Label className="sr-only" htmlFor={`review-comment-${doc.id}`}>Review comment</Label><Input id={`review-comment-${doc.id}`} maxLength={2000} placeholder="Review comment" value={reviewDraft[doc.id]?.comment??doc.adminComment??''} onChange={event=>setReviewDraft(current=>({...current,[doc.id]:{status:current[doc.id]?.status??doc.status??'submitted',comment:event.target.value}}))}/>
                            <Button size="sm" variant="outline" onClick={()=>void updateReview(doc)}>Save review</Button>
                          </div>}
                          {doc.entryKind==='report'&&<div className="text-sm whitespace-pre-line">{doc.report&&<p>{doc.report}</p>}{doc.keysDetails&&<p><strong>Keys:</strong> {doc.keysDetails}</p>}{doc.otherDetails&&<p><strong>Other details:</strong> {doc.otherDetails}</p>}</div>}
                          {(doc.references?.length||0)>1&&<details><summary>Related records ({doc.references!.length})</summary>{workspaceReferences(doc).filter(ref=>ref.id!==doc.id).map(ref=><div key={ref.id}><strong>{ref.documentName}</strong><p>{documentTypeLabel(ref.documentType)} · {ref.status||'Recorded'} {ref.financialYear} {ref.period} {ref.amount&&` · Reported amount: ${ref.amount}`}</p>{ref.description&&<p>{ref.description}</p>}<Button type="button" variant="outline" size="sm" onClick={()=>setSelectedRecordId(String(ref.id))}>Use this record</Button>{ref.workflowPath&&<Button type="button" variant="outline" size="sm" onClick={()=>navigate(ref.workflowPath)}>Open workflow</Button>}</div>)}</details>}
                          {doc.description && (
                            <p className="text-sm mt-2">{doc.description}</p>
                          )}
                          <p className="text-xs text-muted-foreground mt-2">
                            Uploaded: {formatDisplayDate(doc.createdAt)} · {doc.uploaderRole||doc.userName||'Authorized account'}
                            <span className="block">Access: {doc.accessLabel||({property:'Property members',tenancy:'Selected tenancy and Owner',private:'Uploader and Admin',admin:'Admin only',workflow:'Workflow permissions'} as Record<string,string>)[doc.sharingScope||'']||'Existing property permissions'}</span>
                          </p>
                        </div>
                        <div className={styles.rowActions}>
                          {doc.entryKind!=='report'&&<Button
                            variant="outline"
                            size="sm"
                            disabled={!doc.fileUrl} aria-label={`Open ${doc.documentName}`}
                            onClick={() => setViewingDocument(doc)}
                          >
                            <Eye className="h-4 w-4" /> View
                          </Button>}
                          {doc.entryKind!=='report'&&<><Button variant="outline" size="sm" disabled={!doc.fileUrl} onClick={()=>void downloadDocument(doc)}>Download</Button>{!doc.fileUrl&&<span>File unavailable</span>}</>}
                          {doc.workflowPath&&<Button variant="outline" size="sm" onClick={()=>navigate(doc.workflowPath!)}>{doc.entryKind==='report'?'Open Report':'Open workflow'}</Button>}
                          {doc.canManage&&<Button variant="outline" size="sm" onClick={()=>void renameDocument(doc)}>Rename</Button>}
                          {doc.canDelete&&!doc.archived&&<Button variant="outline" size="sm" onClick={()=>void handleDelete(doc.id)}>Archive</Button>}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
            {nextCursor&&<Button variant="outline" disabled={loadingMore} onClick={()=>void loadMore()}>{loadingMore?'Loading...':'Load More Documents'}</Button>}
          </CardContent>
        </Card>

        {/* Add Document Dialog */}
        <Dialog open={showAddForm} onOpenChange={open=>{if(open)setShowAddForm(true);else closeUpload();}}>
          <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto" onInteractOutside={event=>event.preventDefault()} onEscapeKeyDown={event=>{if(submitting||inspectionBusy)event.preventDefault();}}>
            <DialogHeader>
              <DialogTitle>Add Document</DialogTitle>
              <DialogDescription>
                Upload a document for this property
              </DialogDescription>
            </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="documentType">Document Type *</Label>
                <Select disabled={submitting||inspectionBusy} value={documentUploadType(documentType)} onValueChange={changeDocumentChoice}>
                  <SelectTrigger id="documentType">
                    <SelectValue placeholder="Select document type" />
                  </SelectTrigger>
                  <SelectContent>
                  {DOCUMENT_UPLOAD_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value} disabled={option.value==='inspection_report'&&!capabilities?.canCreateInspection}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {fieldErrors.documentType&&<p role="alert" className="text-sm text-destructive">{fieldErrors.documentType}</p>}
              </div>

            <form onSubmit={event=>documentType==='inspection_report'&&capabilities?.canCreateInspection?inspection.handleSubmit(event):handleSubmit(event)} className="space-y-4">
            {documentType==='inspection_report'&&capabilities?.canCreateInspection&&inspection.fields}
            <fieldset hidden={documentType==='inspection_report'} disabled={documentType==='inspection_report'} className="space-y-4 min-w-0">
              {documentUploadType(documentType)==='Receipt'&&<div className="space-y-2"><Label htmlFor="receiptType">Receipt type</Label><select id="receiptType" className="w-full rounded border p-2" disabled={submitting} value={documentType} onChange={event=>{if(RECEIPT_UPLOAD_OPTIONS.some(option=>option.value===event.target.value))changeStoredDocumentType(event.target.value);}}>{RECEIPT_UPLOAD_OPTIONS.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></div>}

              {uploadError&&<p role="alert" className="text-sm text-destructive">{uploadError}</p>}
              {submitting&&<div role="status"><p>Uploading and saving document...</p><progress aria-label="Uploading document" className="w-full"/></div>}
              <div className="space-y-2">
                <Label htmlFor="documentName">Document Name (Optional)</Label>
                <Input
                  id="documentName"
                  placeholder="Enter document name"
                  value={documentName}
                  onChange={(e) => setDocumentName(e.target.value)}
                  maxLength={150}
                />
                {fieldErrors.documentName&&<p role="alert" className="text-sm text-destructive">{fieldErrors.documentName}</p>}
              </div>

              <div className="space-y-2"><Label htmlFor="document-sharing">Who can access</Label><select id="document-sharing" className="w-full rounded border p-2" value={sharingScope} onChange={event=>setSharingScope(event.target.value)}>{(capabilities?.scopes||[]).map(scope=><option key={scope} value={scope}>{['pre_leased','manage'].includes(property?.listingType)&&scope==='property'?'Owner and Admin':({property:'Property members',tenancy:'Selected tenancy and Owner',private:'Only me and Admin',admin:'Admin only'} as Record<string,string>)[scope]}</option>)}</select>{sharingScope==='tenancy'&&<><Label htmlFor="document-tenancy">Tenancy</Label><select id="document-tenancy" className="w-full rounded border p-2" value={tenancyId} onChange={event=>setTenancyId(event.target.value)}>{capabilities?.tenancies.map(tenant=><option key={tenant.id} value={tenant.id}>{tenant.label}</option>)}</select></>}{fieldErrors.sharingScope&&<p role="alert" className="text-sm text-destructive">{fieldErrors.sharingScope}</p>}</div>
              {["tds_report","payment_receipt"].includes(documentType) && <div className="grid gap-3 sm:grid-cols-2">{Object.entries(metadata).map(([key,value])=><div key={key}><Label htmlFor={key}>{({financialYear:"Financial year",period:"Reporting period",amount:"Reported amount (₹)",receiptDate:"Receipt date"} as Record<string,string>)[key]}</Label><Input id={key} type={key==="receiptDate"?"date":key==="amount"?"number":"text"} min={key==="amount"?0:undefined} step={key==="amount"?'0.01':undefined} maxLength={key==="amount"?undefined:80} value={value} onChange={e=>setMetadata({...metadata,[key]:e.target.value})}/>{key==='amount'&&<AmountInWords amount={value}/>} {fieldErrors[key]&&<p role="alert" className="text-sm text-destructive">{fieldErrors[key]}</p>}</div>)}</div>}
              <div className="space-y-2">
                <Label htmlFor="file">File *</Label>
                {fileUrl ? (
                  <div className="flex items-center gap-2 p-2 border rounded">
                    <FileText className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm flex-1">File selected</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setFileUrl("");
                        setSelectedFile(null);
                        if (fileInputRef.current) {
                          fileInputRef.current.value = '';
                        }
                      }}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <div>
                    <Input
                      type="file"
                      accept={isSupportingUpload?"application/pdf,image/jpeg,image/png,image/webp":"application/pdf,image/jpeg,image/png,image/webp,image/gif"}
                      onChange={handleFileUpload}
                      ref={fileInputRef}
                      className="hidden"
                      id="file"
                    />
                    <Label
                      htmlFor="file"
                      className="flex items-center gap-2 cursor-pointer border rounded p-2 hover:bg-gray-50"
                    >
                      <Upload className="h-4 w-4" />
                      <span className="text-sm">Upload File (Image or PDF)</span>
                    </Label>
                  </div>
                )}
                {fieldErrors.file&&<p role="alert" className="text-sm text-destructive">{fieldErrors.file}</p>}
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">Description (Optional)</Label>
                <Textarea
                  id="description"
                  placeholder="Enter document description..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  maxLength={1000}
                />
                {fieldErrors.description&&<p role="alert" className="text-sm text-destructive">{fieldErrors.description}</p>}
              </div>

            </fieldset>
              <div className="flex gap-4">
                <Button
                  type="submit"
                  disabled={submitting||inspectionBusy||!documentType||(documentType!=='inspection_report'&&!fileUrl)}
                  className="flex-1"
                >
                  {(submitting||inspectionBusy) ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Uploading...
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 mr-2" />
                      {documentType==='inspection_report'?'Submit Report':'Upload Document'}
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeUpload}
                  disabled={submitting||inspectionBusy}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* View Document Dialog */}
        <Dialog open={!!viewingDocument} onOpenChange={(open) => !open && setViewingDocument(null)}>
          <DialogContent className="max-w-4xl max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{viewingDocument?.documentName}</DialogTitle>
              <DialogDescription>
                Type: {viewingDocument?.documentType}
              </DialogDescription>
            </DialogHeader>
            {viewingDocument && (
              <div className="mt-4">
                {viewingDocument.fileUrl.startsWith('/api/media/')&&fileAccess.phase!=='ready' ? (
                  <div role="status" className="space-y-3 p-6 text-sm"><p>{fileAccess.message||'Preparing secure file access...'}</p>{!['preparing','retrying'].includes(fileAccess.phase)&&<Button type="button" variant="outline" onClick={()=>void retryFileAccess()}>Retry secure file access</Button>}</div>
                ) : previewFailed ? (
                  <div role="alert" className="space-y-3 p-6 text-sm"><p>This file could not be opened. Check your connection or contact support if access was removed.</p><Button type="button" variant="outline" onClick={()=>{setPreviewFailed(false);setPreviewRevision(value=>value+1);}}>Retry preview</Button></div>
                ) : viewingDocument.contentType?.startsWith('image/') || viewingDocument.fileUrl.startsWith('data:image/') ? (
                  <img
                    key={`${viewingDocument.id}:${fileAccess.revision}:${previewRevision}`}
                    src={viewingDocument.fileUrl}
                    onError={()=>setPreviewFailed(true)}
                    alt={viewingDocument.documentName}
                    className="max-w-full h-auto rounded-md border"
                  />
                ) : viewingDocument.contentType==='application/pdf' || viewingDocument.fileUrl.includes('pdf') || viewingDocument.fileUrl.startsWith('data:application/pdf') ? (
                  <iframe
                     key={`${viewingDocument.id}:${fileAccess.revision}:${previewRevision}`}
                     src={viewingDocument.fileUrl}
                     onError={()=>setPreviewFailed(true)}
                     className="w-full h-[min(600px,65dvh)] border rounded"
                     title={viewingDocument.documentName}
                  />
                ) : (
                  <div className="p-8 text-center text-muted-foreground">
                    <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
                    <p>Preview not available for this file type</p>
                    <a
                      href={viewingDocument.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:underline mt-2 inline-block"
                    >
                      Download File
                    </a>
                  </div>
                )}
                {viewingDocument.description && (
                  <p className="mt-4 text-sm">{viewingDocument.description}</p>
                )}
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </>
  );
};

export default AttachDocuments;
