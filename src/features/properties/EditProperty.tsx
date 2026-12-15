"use client";
import {readFormResponse,FormRequestError} from '@/lib/form-response';
import {propertyHasActiveTenancy,isTenancyProtectedField,ACTIVE_TENANCY_EDIT_NOTICE} from '@/lib/property-tenancy-edit';
import {PropertyIntakeHeader} from './PropertyFormSteps';
import editStyles from './EditProperty.module.css';
import {OWNER_STEPS,ownerFieldStep as propertyFieldSection} from './property-form-navigation';
import {propertyEditDefaults,propertyEditError,focusEditPropertyError} from '@/lib/property-edit-form';
import EditPropertyImages from './EditPropertyImages';
import NextAgreementFields from '@/components/NextAgreementFields';
import {emptyNextAgreementDraft,type NextAgreementDraft} from '@/lib/next-agreement-draft';
import {calculateAgreementEndDate} from '@/lib/rent-schedule';
import StructuredAddressFields from '@/components/StructuredAddressFields';
import {propertyAddressSchema,propertyAddressDisplay,propertyAddressDraft} from '@/lib/property-address';
import {propertyEditPayload} from '@/lib/property-edit-payload';
import {formatDisplayDateTime} from '@/lib/date-format';

import PropertyPurposeFields,{purposeFormSchema} from "./PropertyPurposeFields";
import {uploadSupportingDocument,validateSupportingDocuments} from "@/lib/supporting-documents";
import {normalizePurpose} from "@/lib/property-purpose";

import styles from "./PropertyForm.module.css";

import ClientPropertyFields, {clientPropertySchema} from './ClientPropertyFields';
import { apiFetch } from '@/lib/api-client';
import AmountInWords from '@/components/AmountInWords';

import { Link, useParams, useNavigate, useLocation } from "@/lib/navigation";
import { ArrowLeft, Building2, CheckCircle2, CheckSquare, Loader2, XCircle } from "lucide-react";
import { Button } from "@/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/ui/form";
import { Input } from "@/ui/input";
import { DatePicker } from "@/ui/date-picker";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/ui/select";
import { Textarea } from "@/ui/textarea";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useEffect, useState, useRef } from "react";
import { auth } from "../../firebase";
import { toast } from "@/hooks/use-toast";
import { X } from "lucide-react";
import { API_BASE_URL } from "../../utils/config";
import { FurnishedChecklistModal } from "./FurnishedChecklistModal";
import { uploadBase64Image } from "../../services/uploadService";
import { usePropertyDetails } from "../../hooks/useProperties";
import { useQueryClient } from "@tanstack/react-query";
import {PROPERTY_CONFIGURATIONS,propertyCategory,structureUsesPlotArea} from '@/lib/property-category';
import {activeFurnishedItems,supportsFurnishedChecklist} from '@/lib/property-furnishing';



const formSchema = z.object({
  ...purposeFormSchema,
  ...clientPropertySchema,
  propertyTitle: z.string().min(1, "Property title is required"),
  propertyType: z.string().min(1, "Property type is required"),
  // Legacy commercial and industrial records may not have a residential BHK
  // layout. Preserve those records without forcing an unrelated value.
  configuration: z.string().optional(),
  listingType: z.string().min(1, "Listing type is required"),
  unitNumber: z.string().optional(),
  floor: z.string().optional(),
  location: z.string().min(1, "Location is required"),
  structuredAddress: propertyAddressSchema.optional(),
  carpetArea: z.string().optional(),
  plotArea: z.string().optional(),
  constructedArea: z.string().optional(),



  // Pricing Details
  monthlyRent: z.string().optional(),
  sellingPrice: z.string().optional(),
  paymentDueDate: z.string().optional(),
  escalationPercentage:z.string().optional(),
  escalationAmount:z.string().optional(),
  monthlyRent1stYear: z.string().optional(),
  monthlyRent2ndYear: z.string().optional(),
  monthlyRent3rdYear: z.string().optional(),
  monthlyRent4thYear: z.string().optional(),
  rentFromDate1: z.string().optional(),
  rentToDate1: z.string().optional(),
  rentFromDate2: z.string().optional(),
  rentToDate2: z.string().optional(),
  securityDeposit: z.string().optional(),
  agreementPeriod: z.string().optional(),
  agreementStartDate: z.string().optional(),
  agreementEndDate: z.string().optional(),
  noticePeriod: z.string().optional(),
  lockInPeriod: z.string().optional(),
  unitCondition: z.string().optional(),
  maintenanceToBePaidBy: z.string().optional(),
  rentalStatus: z.string().optional(),
  projectCondition:z.string().optional(),
  possessionDate:z.string().optional(),
  saleStatus: z.string().optional(),
  buyerFirstName: z.string().optional(),
  buyerLastName: z.string().optional(),
  buyerPhone: z.string().optional(),
  images: z.array(z.string()).optional(),
  internalImages: z.array(z.string()).optional(),
  nextAgreementDraft:z.custom<NextAgreementDraft|null>().optional(),
  specificComments: z.string().optional(),
  furnishedChecklist: z.array(z.object({
    id: z.string(),
    name: z.string(),
    checked: z.boolean(),
    quantity: z.number().min(1).default(1),
    category: z.enum(['basic', 'kitchen', 'bedroom', 'living', 'appliances', 'other', 'semifurnished', 'storage', 'office', 'infrastructure', 'safety', 'machinery', 'utilities'])
  })).optional(),
});

type FormData = z.infer<typeof formSchema>;

interface Property {
  [key:string]:any;
  rentTermsVersion?:number;
  preLeased?: any;managementServices?:string[];managementDescription?:string;investment?:{monthlyRentalIncome:number;annualRentalIncome:number;grossYield:number;leaseEndDate:string;leaseReviewRequired:boolean;verificationStatus:string};
  userRole?:string;
  id: string;
  title: string;
  propertyType: string;
  configuration: string;
  listingType: string;
  unitNumber: string;
  floor: string;
  location: string;
  carpetArea: string;
  plotArea: string;
  constructedArea: string;

  // Tenant Information
  tenantName: string;
  personName: string;
  mobileNumber: string;
  primaryNo: string;
  ultNo: string;

  // Pricing Details
  monthlyRent: string;
  sellingPrice: string;
  monthlyRent1stYear: string;
  monthlyRent2ndYear: string;
  monthlyRent3rdYear: string;
  monthlyRent4thYear: string;
  rentFromDate1: string;
  rentToDate1: string;
  rentFromDate2: string;
  rentToDate2: string;
  securityDeposit: string;
  agreementPeriod: string;
  agreementStartDate: string;
  agreementEndDate: string;
  noticePeriod: string;
  lockInPeriod: string;
  unitCondition: string;
  maintenanceToBePaidBy: string;
  rentalStatus: string;
  images: string[];
  specificComments: string;
  furnishedChecklist: {
    id: string;
    name: string;
    checked: boolean;
    category: 'basic' | 'kitchen' | 'bedroom' | 'living' | 'appliances' | 'other' | 'semifurnished' | 'storage' | 'office' | 'infrastructure' | 'safety' | 'machinery' | 'utilities';
  }[];
  ownerUID: string;

  // Tenants array
  tenants?: any[];
  buyers?: any[];

  // Status and timestamps
  isActive: boolean;
  isRented: boolean;
  isSold: boolean;
  createdAt: string;
  updatedAt: string;
}

const EditProperty = () => {
  const { propertyId } = useParams();
  const navigate = useNavigate();
  const [leaseFiles,setLeaseFiles]=useState<Partial<Record<"lease"|"proof",File>>>({});
  const evidenceKeys=useRef({lease:crypto.randomUUID(),proof:crypto.randomUUID()});
  const location = useLocation();
  const queryClient = useQueryClient();
  const isRenewalMode = new URLSearchParams(location.search).get('mode') === 'renewal';
  const [property, setProperty] = useState<Property | null>(null);
  const contractLocked=propertyHasActiveTenancy(property||{});
  const [uploadedImages, setUploadedImages] = useState<string[]>([]);
  const [uploadedInternalImages,setUploadedInternalImages]=useState<string[]>([]);
  const uploadLock=useRef(false),hydratedId=useRef<string>('');
  const [showFurnishedModal, setShowFurnishedModal] = useState(false);
  const [furnishedChecklist, setFurnishedChecklist] = useState<any[]>([]);
  const [furnishingSelectionChanged,setFurnishingSelectionChanged]=useState(false);
  const [isUploading, setIsUploading] = useState(false);



  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      propertyTitle: "",
      propertyType: "",
      configuration: "",
      listingType: "",
      unitNumber: "",
      floor: "",
      location: "",
      carpetArea: "",
      plotArea: "",
      constructedArea: "",




      // Pricing Details
      monthlyRent: "",
      sellingPrice: "",
      monthlyRent1stYear: "",
      monthlyRent2ndYear: "",
      monthlyRent3rdYear: "",
      monthlyRent4thYear: "",
      rentFromDate1: "",
      rentToDate1: "",
      rentFromDate2: "",
      rentToDate2: "",
      securityDeposit: "",
      agreementPeriod: "",
      agreementStartDate: "",
      agreementEndDate: "",
      noticePeriod: "",
      lockInPeriod: "",
      unitCondition: "",
      maintenanceToBePaidBy: "",
      rentalStatus: "",
      saleStatus: "available",
      buyerFirstName: "",
      buyerLastName: "",
      buyerPhone: "",
      images: [],
      specificComments: "",
      furnishedChecklist: [],
    },
  });

  const [saveError,setSaveError]=useState('');
  const editForm=useRef<HTMLFormElement>(null),submitLock=useRef(false);
  const busy=form.formState.isSubmitting||isUploading;
  const showError=(field:string,message:string)=>{
    form.setError(field as keyof FormData,{type:'manual',message});setSaveError(message);
    focusEditPropertyError(editForm.current,field,propertyFieldSection(field.split('.')[0]));
  };
  const validateEdit=()=>{
    form.clearErrors();setSaveError('');
    const data=form.getValues(),result=formSchema.safeParse(data);
    if(!result.success){const issues=result.error.issues.filter(issue=>!(issue.path[0]==='preLeased'&&data.listingType!=='pre_leased')).sort((a,b)=>propertyFieldSection(String(a.path[0]))-propertyFieldSection(String(b.path[0])));
      for(const issue of issues)form.setError(issue.path.join('.') as Parameters<typeof form.setError>[0],{type:'manual',message:issue.message});
      if(issues.length){const first=issues[0];setSaveError(first.message);focusEditPropertyError(editForm.current,first.path.join('.'),propertyFieldSection(String(first.path[0])));return false;}}
    const issue=propertyEditError(data,form.formState.dirtyFields,property||{});
    if(issue){showError(issue.field,issue.message);return false;}
    const controls=editForm.current?Array.from(editForm.current.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea')):[];
    const changedSections=new Set(Object.keys(form.formState.dirtyFields).map(propertyFieldSection));
    const native=controls.find(control=>!control.matches(':disabled')&&control.type!=='file'&&control.type!=='hidden'&&changedSections.has(Number(control.closest('[data-edit-section]')?.getAttribute('data-edit-section')))&&!control.checkValidity());
    if(native){setSaveError(native.validationMessage);native.scrollIntoView({block:'center'});native.focus({preventScroll:true});return false;}
    return true;
  };
  const submitEdit=async(event:React.FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(submitLock.current||uploadLock.current||busy||!isPropertyEditable()||!validateEdit())return;
    submitLock.current=true;
    try{await form.handleSubmit(onSubmit,errors=>{const field=Object.keys(errors).sort((a,b)=>propertyFieldSection(a)-propertyFieldSection(b))[0]||'propertyTitle';showError(field,'Please review the highlighted fields.');})(event);}
    finally{submitLock.current=false;}
  };
  const dirtyFields = form.formState.dirtyFields; // Subscribe before render so explicit edits are tracked.

  const { data: propertyData, isLoading: loading } = usePropertyDetails(propertyId);

  useEffect(() => {
    if (propertyData) {
      if(hydratedId.current===String(propertyData.id)&&(form.formState.isDirty||submitLock.current||uploadLock.current))return;
      if(hydratedId.current!==String(propertyData.id)){setSaveError('');setLeaseFiles({});evidenceKeys.current={lease:crypto.randomUUID(),proof:crypto.randomUUID()};}
      hydratedId.current=String(propertyData.id);
      setProperty(propertyData);
      const values=propertyEditDefaults(propertyData);
      setUploadedImages(values.images);
      setUploadedInternalImages(values.internalImages);
      setFurnishedChecklist(values.furnishedChecklist);
      setFurnishingSelectionChanged(false);
      form.reset(values as FormData);
    }
  }, [propertyData, form]);




  // Image handling functions
  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>,internal=false) => {
    if(uploadLock.current||submitLock.current||!isPropertyEditable())return;
    const selectedInput=event.currentTarget;
    const setImages=internal?setUploadedInternalImages:setUploadedImages;
    const fieldName=internal?'internalImages':'images';
    const files = event.target.files;
    if (!files) return;

    const totalImages = (internal?uploadedInternalImages:uploadedImages).length + files.length;
    if (totalImages > 6) {
      toast({
        title: "Too many images",
        description: "You can upload maximum 6 images per property.",
        variant: "destructive",
      });
      return;
    }

    uploadLock.current=true;
    setIsUploading(true);

    for (const file of Array.from(files)) {
      if (file.type.startsWith('image/')) {
        try {
          // Convert file to base64
          const reader = new FileReader();
          const base64Promise = new Promise<string>((resolve, reject) => {
            reader.onload = (e) => resolve(e.target?.result as string);
            reader.onerror = reject;
          });
          reader.readAsDataURL(file);
          const base64Image = await base64Promise;

          try {
            // Upload to Cloudflare R2
            const uploadedUrl = await uploadBase64Image(base64Image, 'properties', internal?'internal':`edit-${propertyId}`);

            setImages(prev => {
              const newImages = [...prev, uploadedUrl];
              form.setValue(fieldName, newImages,{shouldDirty:true});
              return newImages;
            });

            toast({
              title: "Image uploaded",
              description: "Image uploaded successfully to cloud storage.",
            });
          } catch (uploadError) {

            // Fallback to base64 if R2 upload fails
            setImages(prev => {
              const newImages = [...prev, base64Image];
              form.setValue(fieldName, newImages,{shouldDirty:true});
              return newImages;
            });

            toast({
              title: "Image saved locally",
              description: "Cloud upload failed, image will be uploaded when saving.",
              variant: "destructive",
            });
          }
        } catch (error) {

          toast({
            title: "Upload failed",
            description: "Failed to read the image file.",
            variant: "destructive",
          });
        }
      }
    }

    uploadLock.current=false;
    setIsUploading(false);

    selectedInput.value='';
  };

  const removeImage = (index: number,internal=false) => {
    if(uploadLock.current||submitLock.current||!isPropertyEditable())return;
    const setImages=internal?setUploadedInternalImages:setUploadedImages;
    const fieldName=internal?'internalImages':'images';
    setImages(prev => {
      const newImages = prev.filter((_, i) => i !== index);
      form.setValue(fieldName, newImages,{shouldDirty:true});
      return newImages;
    });
  };

  const getConfigurationOptions = () => {
    const current=form.watch('configuration');
    return [...(current&&!PROPERTY_CONFIGURATIONS.includes(current as typeof PROPERTY_CONFIGURATIONS[number])?[{value:current,label:current}]:[]),...PROPERTY_CONFIGURATIONS.map(value=>({value,label:value}))];
  };

  const includesRent=['rent','sell_rent'].includes(form.watch('listingType')),includesSale=['sell','sell_rent'].includes(form.watch('listingType'));
  const editCategory=propertyCategory(form.watch('propertyCategory')||form.watch('propertyType'));
  const editPlotStructure=structureUsesPlotArea(form.watch('structure'));
  const editStructure=form.watch('structure');
  const editUnitCondition=form.watch('unitCondition');
  const showFurnishedChecklist=supportsFurnishedChecklist(editUnitCondition,editStructure);
  const clearFurnishedChecklist=()=>{setFurnishedChecklist([]);setShowFurnishedModal(false);form.setValue('furnishedChecklist',[],{shouldDirty:true});setFurnishingSelectionChanged(true);};

  useEffect(()=>{
    if(form.formState.dirtyFields.structure&&!supportsFurnishedChecklist(form.getValues('unitCondition'),editStructure))clearFurnishedChecklist();
  // Do not treat loading a legacy plot record as an explicit furnishing edit.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[editStructure,form.formState.dirtyFields.structure]);

  const agreementStart=form.watch('agreementStartDate'),agreementPeriod=form.watch('agreementPeriod');
  useEffect(()=>{if(!dirtyFields.agreementStartDate&&!dirtyFields.agreementPeriod)return;const end=calculateAgreementEndDate(agreementStart||'',agreementPeriod||'');if(end)form.setValue('agreementEndDate',end,{shouldDirty:true});},[agreementStart,agreementPeriod,dirtyFields.agreementStartDate,dirtyFields.agreementPeriod,form]);

  const getUnitLabel = () => {
    switch (form.watch("propertyType")) {
      case "residential":
        return "Flat No.";
      case "commercial":
        return "Office / Shop No.";
      case "industrial":
        return "Unit/ Plot No.";
      default:
        return "Unit No.";
    }
  };

  const onSubmit = async (data: FormData) => {
    try {
      const issue=propertyEditError(data,dirtyFields,property||{});if(issue){showError(issue.field,issue.message);return;}
      const currentUser = auth.currentUser;
      if (!currentUser) {
        toast({
          title: "Authentication Required",
          description: "Please sign in to update the property.",
          variant: "destructive",
        });
        return;
      }

      // Filter furnished checklist to only include checked items (saves DB space)
      const checklistApplicable=supportsFurnishedChecklist(data.unitCondition,data.structure);
      const checkedFurnishedItems = activeFurnishedItems(furnishedChecklist,data.unitCondition,data.structure);

      // Prepare update data - map propertyTitle to title for backend consistency
      const { propertyTitle, ...restData } = data;

      // Update the active tenant in the tenants array if it exists
      const updatedTenants = (property?.tenants || []).map(tenant=>tenant.isActive!==true?tenant:{...tenant,monthlyRent:data.monthlyRent,securityDeposit:data.securityDeposit,paymentDueDate:data.paymentDueDate,leaseStartDate:data.agreementStartDate,leaseEndDate:data.agreementEndDate,noticePeriod:data.noticePeriod,lockInPeriod:data.lockInPeriod,escalationPercentage:data.escalationPercentage,escalationAmount:data.escalationAmount});



      // Destructure out system/status fields that must NOT be overwritten on edit.
      // Sending isActive=false would cause the property to disappear from active listing queries.
      const {
        isActive: _isActive,
        isRented: _isRented,
        isSold: _isSold,
        createdAt: _createdAt,
        updatedAt: _updatedAt,
        tenants: _tenants,
        buyers: _buyers,
        ...safeRestData
      } = restData as any;

      let updatedBuyers = (property?.buyers || []).map(buyer=>({...buyer}));

      if (data.listingType === "sell") {
        if (data.saleStatus === "sold") {
          if (updatedBuyers.length === 0) {
            const newBuyer = {
              id: Date.now().toString(),
              firstName: data.buyerFirstName || "",
              lastName: data.buyerLastName || "",
              phone: data.buyerPhone || "",
              isActive: true,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };
            updatedBuyers = [newBuyer];
          } else {
            const lastIndex = updatedBuyers.length - 1;
            const activeBuyer = { ...updatedBuyers[lastIndex] };

            activeBuyer.firstName = data.buyerFirstName || activeBuyer.firstName;
            activeBuyer.lastName = data.buyerLastName || activeBuyer.lastName;
            activeBuyer.phone = data.buyerPhone || activeBuyer.phone;
            activeBuyer.updatedAt = new Date().toISOString();

            updatedBuyers[lastIndex] = activeBuyer;
          }
        }
      }

      const updateData = {
        expectedRentTermsVersion:property?.rentTermsVersion||0,
        ...Object.fromEntries(Object.entries(safeRestData).filter(([key])=>!["saleStatus","buyerFirstName","buyerLastName","buyerPhone"].includes(key))),
        title: propertyTitle,
        images: uploadedImages,
        internalImages:uploadedInternalImages,
        ...(furnishingSelectionChanged?{furnishedChecklist:checkedFurnishedItems}:{}),
        ownerUID: property?.ownerUID || currentUser.uid,
        tenants: updatedTenants,
        isSold: data.listingType === "sell" && data.saleStatus === "sold",
        buyers: updatedBuyers,
      };

      const patch=propertyEditPayload(updateData,dirtyFields,property as any);
      const payload=(dirtyFields.listingType||dirtyFields.preLeased||dirtyFields.sellingPrice)?normalizePurpose(patch,property as any):patch;
      if(Object.keys(payload).every(key=>key==='expectedRentTermsVersion')&&!Object.values(leaseFiles).some(Boolean)){toast({title:'No changes to save',description:'Existing property data is unchanged.'});return;}
      const response = await apiFetch(`${API_BASE_URL}/properties/${propertyId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload)
      });

      const result = await readFormResponse(response);

      if (response.ok&&result.success) {
        if(result.property){
          const saved={...property,...result.property} as Property,values=propertyEditDefaults(saved);
          setProperty(saved);form.reset(values as FormData);setUploadedImages(values.images);setUploadedInternalImages(values.internalImages);setFurnishedChecklist(values.furnishedChecklist);setFurnishingSelectionChanged(false);
        }else form.reset(form.getValues());
        if(data.listingType==='pre_leased'){
          try{for(const kind of ['lease','proof'] as const){const file=leaseFiles[kind];if(file)await uploadSupportingDocument(String(propertyId),file,kind==='lease'?'rental_agreement':'rent_receipt',evidenceKeys.current[kind]);}}
          catch(error){toast({title:'Property saved; evidence upload incomplete',description:'Open private Documents to retry the failed upload. No tenant records were created.',variant:'destructive'});navigate(`/attach-documents/${String(propertyId)}?supporting=1`);return;}
        }

        toast({
          title: "Property Updated!",
          description: result.property?.moderationStatus==='pending_review'?'Changes saved and submitted for admin review.':`${data.propertyTitle} has been successfully updated.`,
        });

        // Refresh the property data to show updated values
        if (propertyId) {
          await queryClient.invalidateQueries({ queryKey: ['property', propertyId] });
          await queryClient.invalidateQueries({ queryKey: ['userProperties'] });
          await queryClient.invalidateQueries({ queryKey: ['allProperties'] });
        }

        // Optional: navigate back or stay on the page
        // navigate("/manage-property");
      } else {
        setSaveError(result.message||"Failed to update property. Please try again.");
        toast({
          title: "Error",
          description: result.message || "Failed to update property. Please try again.",
          variant: "destructive",
        });
      }
    } catch (error) {
      setSaveError(error instanceof Error?error.message:"Failed to connect to server. Please try again.");
      toast({
        title: "Error",
        description: error instanceof Error?error.message:"Failed to connect to server. Please try again.",
        variant: "destructive",
      });
    }
  };

  const isPropertyEditable = () => !!property && String(property.id)===String(propertyId) && !!auth.currentUser && (property.ownerUID === auth.currentUser?.uid || property.userRole === 'admin');
  const getPropertyStatusMessage = () => 'Only the property owner or an administrator can edit these details.';

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p>Loading property details...</p>
        </div>
      </div>
    );
  }

  if (!property) {
    return (
      <main className="container mx-auto py-8 px-4">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Property Not Found</h1>
          <Button onClick={() => navigate("/manage-property")}>
            Back to Properties
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className={`${styles.page} ${styles.compactPage}`}>
      <>
        <title>{String(property.title||form.getValues('propertyTitle')||'Property')}</title>
        <meta name="description" content={`Edit property details for ${property.title}`} />
      </>

      <div className={styles.shell}>
        <PropertyIntakeHeader category={editCategory||property.propertyType} context={property.userRole==='admin'?'Administrator editing':'Owner editing'} action={isRenewalMode?'Renew Agreement - Edit':'Edit'}><Button type="button" variant="ghost" onClick={()=>navigate('/manage-property')}><ArrowLeft className="h-4 w-4 mr-2"/>Back to Manage Properties</Button></PropertyIntakeHeader>
        <Card className={styles.formPanel}>
          {property.updatedAt&&<p className="mb-3 text-xs text-muted-foreground">Last modified: {formatDisplayDateTime(property.updatedAt)}</p>}
          <CardContent>
            <Form {...form}>
              <form data-demo-autofill="off" ref={editForm} noValidate onSubmit={submitEdit} className={`${styles.formBody} space-y-4`}>{contractLocked&&<p role="note" className="rounded border border-[#c89432] bg-[#faf7f1] p-3 text-sm text-[#0b1d39]">{ACTIVE_TENANCY_EDIT_NOTICE}</p>}

<fieldset className={editStyles.section} data-edit-section={1} disabled={busy||!isPropertyEditable()} aria-labelledby="edit-property-section-1"><h2 id="edit-property-section-1">{OWNER_STEPS[0]}</h2>
<ClientPropertyFields form={form} disabled={busy||!isPropertyEditable()} categoryLocked={contractLocked} section="details"/>
{editCategory==='residential'&&!editPlotStructure&&<FormField
                    control={form.control}
                    name="configuration"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Residential layout</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value||''} disabled={!isPropertyEditable()}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select configuration" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {getConfigurationOptions().map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />}
</fieldset>
<fieldset className={editStyles.section} data-edit-section={2} disabled={busy||!isPropertyEditable()} aria-labelledby="edit-property-section-2"><h2 id="edit-property-section-2">{OWNER_STEPS[1]}</h2><div className="grid gap-4 sm:grid-cols-2">
<FormField
                    control={form.control}
                    name="listingType"
                    render={({ field }) => (<fieldset disabled={contractLocked} className="contents">{(
                      <FormItem>
                        <FormLabel>Listing Type</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value} disabled={!isPropertyEditable()}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select listing type" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {field.value&&!['rent','sell','pre_leased','manage'].includes(field.value)&&<SelectItem value={field.value}>{field.value==='sell_rent'?'For Sale and Rent (existing)':field.value}</SelectItem>}
                            <SelectItem value="rent">For Rent</SelectItem>
                            <SelectItem value="sell">For Sale</SelectItem>
                            <SelectItem value="pre_leased">Pre-Leased Sale</SelectItem>
                            <SelectItem value="manage">To Manage</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}</fieldset>)}
                  />
{includesRent&&<FormField control={form.control} name="rentalStatus" render={({field})=>(<fieldset disabled={contractLocked} className="contents">{<FormItem><FormLabel>Rental Status</FormLabel><Select onValueChange={field.onChange} value={field.value||''}><FormControl><SelectTrigger><SelectValue placeholder="Select rental status"/></SelectTrigger></FormControl><SelectContent>{field.value&&!['available','rented'].includes(field.value)&&<SelectItem value={field.value}>{field.value}</SelectItem>}<SelectItem value="available">Available for Rent</SelectItem><SelectItem value="rented">Already Rented Out</SelectItem></SelectContent></Select><FormMessage/></FormItem>}</fieldset>)}/>}
<fieldset disabled={contractLocked} className="contents"><PropertyPurposeFields form={form} existingLease={property?.listingType==='pre_leased'?property.preLeased:undefined} onEvidence={(kind,file)=>{if(file){const error=validateSupportingDocuments([file]);if(error){setLeaseFiles(previous=>({...previous,[kind]:undefined}));toast({title:"Invalid evidence",description:error,variant:"destructive"});return;}}setLeaseFiles(previous=>({...previous,[kind]:file||undefined}));}}/></fieldset>
{includesSale&&<FormField
                      control={form.control}
                      name="saleStatus"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Sale Status</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value} disabled={!isPropertyEditable()}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select sale status" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="available">Available for Sale</SelectItem>
                              <SelectItem value="sold">Sold Out Already</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />}
{includesRent&&<><FormField
                        control={form.control}
                        name={form.watch("rentalStatus") === "rented" ? "monthlyRent" : "expectedRent"}
                        render={({ field }) => (<fieldset disabled={contractLocked&&isTenancyProtectedField(String(form.watch("rentalStatus") === "rented" ? "monthlyRent" : "expectedRent"))} className="contents">{(
                          <FormItem>
                            <FormLabel>{form.watch("rentalStatus") === "rented" ? "Finalized Monthly Rent (₹) *" : "Expected Monthly Rent (₹) *"}</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="e.g., 25000"
                                type="number"
                                disabled={!isPropertyEditable()}
                                {...field}
                              />
                            </FormControl>
                            <AmountInWords amount={field.value}/>
                            <FormMessage />
                          </FormItem>
                        )}</fieldset>)}
                      /></>}
{includesSale&&<FormField
                      control={form.control}
                      name="sellingPrice"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Selling Price (₹) *</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="Enter selling price (e.g., 5000000)"
                              type="number"
                              disabled={!isPropertyEditable()}
                              {...field}
                            />
                          </FormControl>
                          <AmountInWords amount={field.value}/>
                          <FormMessage />
                        </FormItem>
                      )}
                    />}
{form.watch('listingType')==='sell_rent'&&form.watch('rentalStatus')==='rented'&&<FormField control={form.control} name="expectedRent" render={({field})=><FormItem><FormLabel>Expected Monthly Rent (₹)</FormLabel><FormControl><Input type="number" min="0" step="0.01" {...field}/></FormControl><AmountInWords amount={field.value}/><FormMessage/></FormItem>}/>}
</div>{includesSale && form.watch("saleStatus") === "sold" && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 p-6 border rounded-lg">
                    <div className="lg:col-span-3">
                      <h3 className="text-lg font-semibold mb-4">Buyer Information</h3>
                      <p className="text-sm text-muted-foreground mb-4">
                        Please provide the buyer details.
                      </p>
                    </div>

                    <div className="md:col-span-1">
                      <FormField
                        control={form.control}
                        name="buyerFirstName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>First Name <span className="text-red-500">*</span></FormLabel>
                            <FormControl>
                              <Input placeholder="Buyer First Name" disabled={!isPropertyEditable()} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="md:col-span-1">
                      <FormField
                        control={form.control}
                        name="buyerLastName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Last Name <span className="text-red-500">*</span></FormLabel>
                            <FormControl>
                              <Input placeholder="Buyer Last Name" disabled={!isPropertyEditable()} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <div className="md:col-span-1">
                      <FormField
                        control={form.control}
                        name="buyerPhone"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Phone Number <span className="text-red-500">*</span></FormLabel>
                            <FormControl>
                              <Input placeholder="Buyer Phone Number" disabled={!isPropertyEditable()} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </div>
                )}</fieldset>
<fieldset className={editStyles.section} data-edit-section={3} disabled={busy||!isPropertyEditable()} aria-labelledby="edit-property-section-3"><h2 id="edit-property-section-3">{OWNER_STEPS[2]}</h2>
{['residential','commercial'].includes(editCategory||'') && <StructuredAddressFields disabled={!isPropertyEditable()} value={propertyAddressDraft(form.watch('structuredAddress'))} onChange={value=>{form.setValue('structuredAddress',value,{shouldDirty:true});form.setValue('location',propertyAddressDisplay(value),{shouldDirty:true});form.setValue('unitNumber',value.structured.unitNumber||'',{shouldDirty:true});}} error={form.formState.errors.structuredAddress ? 'Please review the address fields.' : undefined}/>}
{!['residential','commercial'].includes(editCategory||'')&&<FormField control={form.control} name="location" render={({field})=><FormItem><FormLabel>Address</FormLabel><FormControl><Input {...field}/></FormControl><FormMessage/></FormItem>}/>}
<fieldset className={editStyles.areaGrid}>
  <legend className="font-semibold mb-3">Unit &amp; Area Details</legend>
  {!['residential','commercial'].includes(editCategory||'')&&<FormField control={form.control} name="unitNumber" render={({field})=><FormItem><FormLabel>{getUnitLabel()}</FormLabel><FormControl><Input disabled={!isPropertyEditable()} {...field} value={field.value||''}/></FormControl><FormMessage/></FormItem>}/>}
  {!editPlotStructure&&<FormField control={form.control} name="floor" render={({field})=><FormItem><FormLabel>Floor</FormLabel><FormControl><Input disabled={!isPropertyEditable()} {...field} value={field.value||''}/></FormControl><FormMessage/></FormItem>}/>}
  {([['carpetArea','Carpet Area','carpetAreaUnit'],['constructedArea','Built-up / Constructed Area','constructedAreaUnit'],['plotArea','Plot Area','plotAreaUnit']] as const).filter(([name])=>editPlotStructure?name==='plotArea':name!=='plotArea').map(([name,label,unitName])=><FormField key={name} control={form.control} name={name} render={({field})=>(<fieldset disabled={contractLocked&&isTenancyProtectedField(String(name))} className="contents">{<FormItem><FormLabel>{label}</FormLabel><div className={editStyles.measurementGrid}><FormControl><Input type="number" min="0" disabled={!isPropertyEditable()} {...field} value={field.value||''}/></FormControl><FormField control={form.control} name={unitName} render={({field:unit})=><FormItem><FormControl><select aria-label={`${label} unit`} disabled={!isPropertyEditable()} className="h-10 rounded border bg-background px-3" {...unit} value={unit.value||''}><option value="">Choose unit</option>{unit.value&&!(name==='plotArea'?['sq ft','sq m','sq yd','acre','hectare']:['sq ft','sq m','sq yd']).includes(unit.value)&&<option value={unit.value}>{unit.value}</option>}{(name==='plotArea'?['sq ft','sq m','sq yd','acre','hectare']:['sq ft','sq m','sq yd']).map(value=><option key={value} value={value}>{value}</option>)}</select></FormControl><FormMessage/></FormItem>}/></div><FormMessage/></FormItem>}</fieldset>)}/>)}
  {!editCategory&&(['areaUnit',...(editPlotStructure?['carpetAreaUnit','constructedAreaUnit']:['plotAreaUnit'])] as Array<'areaUnit'|'carpetAreaUnit'|'constructedAreaUnit'|'plotAreaUnit'>).map(name=><FormField key={name} control={form.control} name={name} render={({field})=>(<fieldset disabled={contractLocked&&isTenancyProtectedField(String(name))} className="contents">{<FormItem><FormLabel>{name==='areaUnit'?'Area unit':name==='plotAreaUnit'?'Plot area unit':name==='carpetAreaUnit'?'Carpet area unit':'Built-up / Constructed area unit'}</FormLabel><FormControl><select aria-label={name} className="h-10 rounded border bg-background px-3" {...field} value={field.value||''}><option value="">Choose unit</option>{field.value&&!['sq ft','sq m','sq yd','acre','hectare'].includes(field.value)&&<option value={field.value}>{field.value}</option>}{(name==='areaUnit'||name==='plotAreaUnit'?['sq ft','sq m','sq yd','acre','hectare']:['sq ft','sq m','sq yd']).map(value=><option key={value} value={value}>{value}</option>)}</select></FormControl><FormMessage/></FormItem>}</fieldset>)}/>)}
</fieldset>
</fieldset>
<fieldset className={editStyles.section} data-edit-section={4} disabled={busy||!isPropertyEditable()} aria-labelledby="edit-property-section-4"><h2 id="edit-property-section-4">{OWNER_STEPS[3]}</h2>
{includesRent&&form.watch('rentalStatus')==='rented'&&<><section className="space-y-3"><h3>Current tenancy</h3>{(property.tenants||[]).filter(tenant=>tenant.isActive===true).map((tenant,index)=><p key={tenant.id||index}>{[tenant.firstName,tenant.lastName].filter(Boolean).join(' ')||'Existing tenant'}{tenant.email?` - ${tenant.email}`:''}</p>)}<p className="text-sm text-muted-foreground">Tenant identities, invitations and detailed rent schedules remain in the existing tenancy workflow.</p><Link to={`/add-tenant/${propertyId}`} className="underline">Manage tenant information and rent schedule</Link></section><div className="grid gap-4 sm:grid-cols-2">
<FormField
                        control={form.control}
                        name="paymentDueDate"
                        render={({ field }) => (<fieldset disabled={contractLocked} className="contents">{(
                          <FormItem>
                            <FormLabel>Payment Due Day</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value} disabled={!isPropertyEditable()}>
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Select day" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {[...Array(31)].map((_, i) => (
                                  <SelectItem key={i + 1} value={(i + 1).toString()}>
                                    {i + 1}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}</fieldset>)}
                      /><FormField control={form.control} name="agreementPeriod" render={({field})=>(<fieldset disabled={contractLocked} className="contents">{<FormItem><FormLabel>Agreement Period (in months)</FormLabel><FormControl><Input type="number" min="1"  {...field} value={field.value||''}/></FormControl><FormMessage/></FormItem>}</fieldset>)}/><FormField
                        control={form.control}
                        name="agreementStartDate"
                        render={({ field }) => (<fieldset disabled={contractLocked} className="contents">{(
                          <FormItem>
                            <FormLabel>Lease Start Date</FormLabel>
                            <FormControl>
                              <DatePicker
                                disabled={!isPropertyEditable()}
                                value={field.value}
                                onChange={field.onChange}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}</fieldset>)}
                      /><FormField
                        control={form.control}
                        name="agreementEndDate"
                        render={({ field }) => (<fieldset disabled={contractLocked} className="contents">{(
                          <FormItem>
                            <FormLabel>Lease End Date</FormLabel>
                            <FormControl>
                              <DatePicker
                                disabled={!isPropertyEditable()}
                                value={field.value}
                                onChange={field.onChange}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}</fieldset>)}
                      />
<FormField control={form.control} name="noticePeriod" render={({field})=>(<fieldset disabled={contractLocked} className="contents">{<FormItem><FormLabel>Notice / Early Termination Period (months)</FormLabel><FormControl><Input type="number" min="0" max="120" {...field} value={field.value||''}/></FormControl><FormMessage/></FormItem>}</fieldset>)}/><FormField control={form.control} name="lockInPeriod" render={({field})=>(<fieldset disabled={contractLocked} className="contents">{<FormItem><FormLabel>Lock-in Period (months)</FormLabel><FormControl><Input type="number" min="0" max="120" {...field} value={field.value||''}/></FormControl><FormMessage/></FormItem>}</fieldset>)}/>
</div><div className="grid gap-4 sm:grid-cols-2">{(["escalationPercentage","escalationAmount"] as const).map(name=><FormField key={name} control={form.control} name={name} render={({field})=>(<fieldset disabled={contractLocked&&isTenancyProtectedField(String(name))} className="contents">{<FormItem><FormLabel>{name==="escalationPercentage"?"Rent escalation percentage":"Rent escalation fixed amount"}</FormLabel><FormControl><Input {...field} value={field.value||""}/></FormControl>{name==='escalationAmount'&&<AmountInWords amount={field.value}/>}<FormMessage/></FormItem>}</fieldset>)}/>)}</div><fieldset disabled={contractLocked} className="contents"><NextAgreementFields preserveInitialValue idPrefix="edit-next-agreement" enabled={!!form.watch('nextAgreementDraft')} currentAgreementEndDate={form.watch('agreementEndDate')||''} value={form.watch('nextAgreementDraft')||emptyNextAgreementDraft()} onEnabledChange={enabled=>form.setValue('nextAgreementDraft',enabled?emptyNextAgreementDraft():null,{shouldDirty:true})} onChange={value=>form.setValue('nextAgreementDraft',value,{shouldDirty:true})}/></fieldset></>}
<div className="grid grid-cols-1 lg:grid-cols-3 gap-6 p-6 border rounded-lg">
                  <div className="lg:col-span-3">
                    <h3 className="text-lg font-semibold mb-2">Unit Condition & Maintenance</h3>
                  </div>

                  <FormField
                    control={form.control}
                    name="unitCondition"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Unit Condition</FormLabel>
                        <Select onValueChange={value=>{field.onChange(value);setFurnishingSelectionChanged(true);if(!supportsFurnishedChecklist(value,editStructure))clearFurnishedChecklist();}} value={field.value||''} disabled={!isPropertyEditable()}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Select condition" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="semi-furnished">Semi Furnished</SelectItem>
                            <SelectItem value="furnished">Furnished</SelectItem>
                            <SelectItem value="unfurnished">Unfurnished</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* Furnished Checklist Button - Aligned with Unit Condition */}
                  {showFurnishedChecklist&&<FormField
                    control={form.control}
                    name="furnishedChecklist"
                    render={() => (
                      <FormItem>
                        <FormLabel>Furnished Items Checklist</FormLabel>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setShowFurnishedModal(true)}
                          className="w-full"
                          disabled={!isPropertyEditable()}
                        >
                          <CheckSquare className="mr-2 h-4 w-4" />
                          Manage Furnished Items Checklist
                          {furnishedChecklist.filter((item: any) => item.checked).length > 0 && (
                            <span className="ml-2 bg-primary text-primary-foreground px-2 py-1 rounded text-xs">
                              {furnishedChecklist.filter((item: any) => item.checked).length} items selected
                            </span>
                          )}
                        </Button>
                        <FormDescription className="text-xs text-muted-foreground">
                          Add items included with this furnished property
                        </FormDescription>
                      </FormItem>
                    )}
                  />}

                  {['rent','sell_rent'].includes(form.watch('listingType')||'') && (
                    <FormField
                      control={form.control}
                      name="maintenanceToBePaidBy"
                      render={({ field }) => (<fieldset disabled={contractLocked} className="contents">{(
                        <FormItem>
                          <FormLabel>Maintenance To Be Paid By</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value} disabled={!isPropertyEditable()}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Select who pays" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="owner">Owner</SelectItem>
                              <SelectItem value="tenant">Tenant</SelectItem>
                              <SelectItem value="shared">Shared</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}</fieldset>)}
                    />
                  )}
                </div>
<div className="grid gap-4 sm:grid-cols-2">{['sell','sell_rent'].includes(form.watch('listingType'))&&<FormField control={form.control} name="projectCondition" render={({field})=><FormItem><FormLabel>Project Condition</FormLabel><FormControl><select disabled={!isPropertyEditable()} className="h-10 w-full rounded border px-3" {...field} value={field.value||''}><option value="">Select project condition</option>{field.value&&!['New Project','Ready Project','Preleased'].includes(field.value)&&<option value={field.value}>{field.value}</option>}{['New Project','Ready Project','Preleased'].map(value=><option key={value}>{value}</option>)}</select></FormControl><FormMessage/></FormItem>}/>}{(['sell','sell_rent'].includes(form.watch('listingType'))||form.watch('listingType')==='rent'&&form.watch('rentalStatus')==='available')&&<FormField control={form.control} name="possessionDate" render={({field})=><FormItem><FormLabel>Possession Date</FormLabel><FormControl><DatePicker disabled={!isPropertyEditable()} value={field.value} onChange={field.onChange}/></FormControl><FormMessage/></FormItem>}/>}</div>
</fieldset>
<fieldset className={editStyles.section} data-edit-section={5} disabled={busy||!isPropertyEditable()} aria-labelledby="edit-property-section-5"><h2 id="edit-property-section-5">{OWNER_STEPS[4]}</h2>
<EditPropertyImages label="Exterior images" images={uploadedImages} busy={busy} onUpload={event=>handleImageUpload(event)} onRemove={index=>removeImage(index)}/>
<EditPropertyImages label="Internal images" images={uploadedInternalImages} busy={busy} onUpload={event=>handleImageUpload(event,true)} onRemove={index=>removeImage(index,true)}/>
<div className="grid grid-cols-1 gap-6 p-6 border rounded-lg">
                  <div>
                    <h3 className="text-lg font-semibold mb-6">Additional Comments</h3>
                  </div>

                  {form.watch('listingType')!=='manage'&&<FormField
                    control={form.control}
                    name="specificComments"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Specific Comments</FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Add any specific comments or notes about the property..."
                            disabled={!isPropertyEditable()}
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />}
                </div>
<p className="text-sm text-muted-foreground">Existing documents are retained. <Link to={`/attach-documents/${propertyId}`} className="underline">Open property documents</Link></p>
</fieldset>
{saveError&&<p role="alert" className="text-destructive">{saveError}</p>}
{!isPropertyEditable() && (
                  <div className="p-4 border border-orange-200 bg-orange-50 rounded-lg">
                    <div className="flex items-center">
                      <div className="flex-shrink-0">
                        <span className="text-orange-600">⚠️</span>
                      </div>
                      <div className="ml-3">
                        <p className="text-sm text-orange-800">
                          {getPropertyStatusMessage()}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
<div className={editStyles.actions}><Button type="button" variant="outline" disabled={busy} onClick={()=>navigate('/manage-property')}>Cancel</Button>{isPropertyEditable()&&<Button type="submit" className={editStyles.save} disabled={busy}>{form.formState.isSubmitting?'Saving...':'Save Changes'}</Button>}</div></form>
            </Form>
          </CardContent>
        </Card>
      </div>

      {/* Furnished Checklist Modal */}
      <FurnishedChecklistModal
        isOpen={showFurnishedModal}
        onClose={() => setShowFurnishedModal(false)}
        onSave={(checklist) => {
          setFurnishedChecklist(checklist);
          form.setValue("furnishedChecklist", checklist,{shouldDirty:true});
          setFurnishingSelectionChanged(true);
        }}
        initialChecklist={furnishedChecklist}
      />
    </main >
  );
};

export default EditProperty;
