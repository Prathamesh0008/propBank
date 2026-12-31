"use client";
import {showFieldErrors,scheduleFormFeedback} from '@/lib/form-feedback';
import {readFormResponse,FormRequestError} from '@/lib/form-response';
import {formatDisplayDate} from '@/lib/date-format';


import { apiFetch } from '@/lib/api-client';

import { useEffect, useRef, useState } from "react";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { DatePicker } from "@/ui/date-picker";
import { Label } from "@/ui/label";
import { Checkbox } from "@/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/ui/select";
import { useToast } from "@/hooks/use-toast";
import { auth } from "@/firebase";
import { API_BASE_URL } from "@/utils/config";
import { Loader2, Send } from "lucide-react";
import { EMAIL_PATTERN, indiaCalendarDate, validateIndianContact } from '@/lib/form-validation';
import {
  BHK_OPTIONS,
  parseBhkSelections,
  serializeBhkSelections,
  formatBhkSelectionLabel,
} from '@/lib/property-bhk';
import { PROPERTY_STRUCTURES } from '@/lib/property-category';
import { MultiSelectDropdown } from '@/components/MultiSelectDropdown';

interface GeneralInquiryFormProps {
  onSuccess?: () => void;
  hideHeader?: boolean;
  disableDemoAutofill?: boolean;
  /** Homepage-only presentation; submission and validation remain shared. */
  compact?: boolean;
  alwaysShowCallback?: boolean;
}

const GeneralInquiryForm = ({ onSuccess, hideHeader, disableDemoAutofill = false, compact = false, alwaysShowCallback = false }: GeneralInquiryFormProps) => {
  const { toast } = useToast();
  const submission=useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors,setErrors]=useState<Record<string,string>>({});
  const [openMenu,setOpenMenu]=useState<'bhk'|'structure'|null>(null);

  const [formData, setFormData] = useState({
    listingType: "", // buy, rent, or sell
    propertyType: "", // residential, commercial, industrial
    bhk: "",
    structure: "",
    location: "",
    name: "",
    email: "",
    mobile: "",
    requestVisit: false,
    visitDate: "",
    visitTime: "",
  });

  useEffect(()=>{
    const current=auth.currentUser;
    if(!current)return;
    setFormData(previous=>({...previous,name:previous.name||current.displayName||'',email:previous.email||current.email||''}));
  },[]);

  const handleInputChange = (field: string, value: string | boolean) => {
    setFormData(prev => ({
      ...prev,
      [field]: value,
      ...(field === 'propertyType' ? { bhk: '', structure: '' } : {}),
    }));
    if (field === 'propertyType') setOpenMenu(null);
    setErrors(previous=>({...previous,[field]:'',...(['visitDate','visitTime'].includes(field)?{visitDate:'',visitTime:''}:{})}));
  };

  const bhkSelections = formData.propertyType === 'residential' ? parseBhkSelections(formData.bhk) : [];
  const structureOptions =
    formData.propertyType === 'commercial' || formData.propertyType === 'industrial'
      ? PROPERTY_STRUCTURES[formData.propertyType]
      : [];
  const structureSelections = structureOptions.length
    ? structureOptions.filter(option =>
        formData.structure
          .split(',')
          .map(v => v.trim().toLowerCase())
          .includes(option.toLowerCase())
      )
    : [];
  const structureDisplayText =
    structureSelections.length <= 2
      ? structureSelections.join(', ')
      : `${structureSelections.length} structures selected`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(submission.current)return;
    const submittedForm=e.currentTarget as HTMLFormElement;

    const nextErrors:Record<string,string>={};
    if(!formData.listingType)nextErrors.listingType='Choose whether you want to buy, rent or sell.';
    if(!formData.propertyType)nextErrors.propertyType='Choose a property type.';
    if(!formData.location.trim())nextErrors.location='Enter a city or preferred locality.';
    else if(formData.location.trim().length>160)nextErrors.location='Location must be 160 characters or fewer.';
    if(!formData.name.trim())nextErrors.name='Enter your name.';
    else if(formData.name.trim().length>100)nextErrors.name='Name must be 100 characters or fewer.';
    if(!EMAIL_PATTERN.test(formData.email.trim()))nextErrors.email='Enter a valid email address.';
    const mobileError=validateIndianContact(formData.mobile);if(mobileError)nextErrors.mobile=mobileError;
    const callbackRequested=alwaysShowCallback?Boolean(formData.visitDate||formData.visitTime):formData.requestVisit;
    if(callbackRequested){
      if(!formData.visitDate||formData.visitDate<indiaCalendarDate())nextErrors.visitDate='Choose today or a future callback date.';
      if(!formData.visitTime)nextErrors.visitTime='Choose a callback time.';
      if(alwaysShowCallback&&formData.visitDate&&formData.visitTime){
        const time=/^(0[1-9]|1[0-2]):([0-5]\d) (AM|PM)$/.exec(formData.visitTime);
        const hour=time?(Number(time[1])%12)+(time[3]==='PM'?12:0):0;
        const callbackAt=time?new Date(`${formData.visitDate}T${String(hour).padStart(2,'0')}:${time[2]}:00+05:30`).getTime():NaN;
        if(!Number.isFinite(callbackAt)||callbackAt<=Date.now())nextErrors.visitTime='Choose a future callback date and time.';
      }
    }
    setErrors(nextErrors);if(Object.keys(nextErrors).length){scheduleFormFeedback(submittedForm);return;}

    submission.current=true;setIsSubmitting(true);

    try {
      const currentUser = auth.currentUser;

      const bhkValue = formData.propertyType === 'residential' ? serializeBhkSelections(bhkSelections) : '';
      const structureValue = structureOptions.length ? structureSelections.join(',') : '';
      const detailText = bhkValue
        ? ` (${bhkSelections.map(v => `${v} BHK`).join(', ')})`
        : structureValue
          ? ` (${structureSelections.join(', ')})`
          : '';

      // Prepare notification payload for admin
      const notificationPayload = {
        type: "general_inquiry",
        title: "New General Inquiry",
        message: `${formData.name} is interested in ${formData.listingType === 'buy' ? 'buying' : formData.listingType === 'sell' ? 'selling' : 'renting'} a ${formData.propertyType} property${detailText}.${callbackRequested ? ` Preferred ${alwaysShowCallback?'callback':'visit or callback'} time: ${formatDisplayDate(formData.visitDate)} at ${formData.visitTime}.` : ''}`,
        // Inquiry details
        inquiryType: formData.listingType,
        propertyType: formData.propertyType,
        ...(bhkValue ? { bhk: bhkValue } : {}),
        ...(structureValue ? { structure: structureValue } : {}),
        location: formData.location.trim(),
        requestVisit: callbackRequested,
        visitDate: formData.visitDate || "",
        visitTime: formData.visitTime || "",
        // User details from form
        userName: formData.name,
        userEmail: formData.email,
        userPhone: formData.mobile,
        // Logged in user details (if available)
        userId: currentUser?.uid || "",
        loggedInUserEmail: currentUser?.email || "",
        loggedInUserName: currentUser?.displayName || "",
        // Metadata
        timestamp: new Date().toISOString(),
        isRead: false,
        priority: "medium",
      };

      //

      const response = await apiFetch(`${API_BASE_URL}/admin/notifications`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(notificationPayload),
      });

      const data = await readFormResponse(response);

      if (data.success) {
        toast({
          title: "Inquiry Submitted!",
          description: "We will contact you soon regarding your inquiry.",
        });

        // Reset form
        setFormData({
          listingType: "",
          propertyType: "",
          bhk: "",
          structure: "",
          location: "",
          name: "",
          email: "",
          mobile: "",
          requestVisit: false,
          visitDate: "",
          visitTime: "",
        });
        setOpenMenu(null);

        onSuccess?.();
      } else {
        if(response.status===429) {
          toast({title:'Please wait',description:data.message||'Too many enquiries. Please wait one minute before retrying.',variant:'destructive'});
          return;
        }
        throw new Error(data.message || "Failed to submit inquiry");
      }
    } catch (error) {
      if(error instanceof FormRequestError&&error.kind==='validation'&&submittedForm)showFieldErrors(submittedForm,error.fields);
      toast({title:error instanceof FormRequestError&&error.status===429?'Please wait':'Error',description:error instanceof FormRequestError?error.message:'Failed to submit inquiry. Please try again.',variant:'destructive'});
    } finally {
      submission.current=false;setIsSubmitting(false);
    }
  };

  return (
    <Card className={`w-full ${compact ? "" : "max-w-md"} mx-auto shadow-none border-0 bg-transparent`}>
      <CardContent className="p-0">
        <form onSubmit={handleSubmit} data-demo-autofill={disableDemoAutofill ? "off" : undefined} className={compact ? undefined : "space-y-4"} data-compact-inquiry={compact || undefined}>
          {/* Buy / Rent Selection */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">I want to{alwaysShowCallback&&<span className="text-destructive" aria-hidden="true"> *</span>}</Label>
            <div className="flex gap-2" role="group" data-field="listingType" aria-label="I want to">
              <Button
                type="button"
                variant={formData.listingType === "buy" ? "default" : "outline"}
                aria-pressed={formData.listingType === "buy"}
                size="sm"
                className="flex-1"
                onClick={() => handleInputChange("listingType", "buy")} aria-invalid={!!errors.listingType} aria-describedby={errors.listingType?'inquiry-listingType-error':undefined}
              >
                Buy
              </Button>
              <Button
                type="button"
                variant={formData.listingType === "rent" ? "default" : "outline"}
                aria-pressed={formData.listingType === "rent"}
                size="sm"
                className="flex-1"
                onClick={() => handleInputChange("listingType", "rent")} aria-invalid={!!errors.listingType} aria-describedby={errors.listingType?'inquiry-listingType-error':undefined}
              >
                Rent
              </Button>
              <Button
                type="button"
                variant={formData.listingType === "sell" ? "default" : "outline"}
                aria-pressed={formData.listingType === "sell"}
                size="sm"
                className="flex-1"
                onClick={() => handleInputChange("listingType", "sell")} aria-invalid={!!errors.listingType} aria-describedby={errors.listingType?'inquiry-listingType-error':undefined}
              >
                Sell
              </Button>
            </div>
            {errors.listingType&&<p id="inquiry-listingType-error" role="alert" className="text-sm text-destructive">{errors.listingType}</p>}
          </div>

          {/* Property Type Selection */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Property Type{alwaysShowCallback&&<span className="text-destructive" aria-hidden="true"> *</span>}</Label>
            <div className="flex gap-2 flex-wrap" role="group" data-field="propertyType" aria-label="Property type">
              <Button
                type="button"
                variant={formData.propertyType === "residential" ? "default" : "outline"}
                aria-pressed={formData.propertyType === "residential"}
                size="sm"
                className="flex-1 min-w-[80px]"
                onClick={() => handleInputChange("propertyType", "residential")} aria-invalid={!!errors.propertyType} aria-describedby={errors.propertyType?'inquiry-propertyType-error':undefined}
              >
                Residential
              </Button>
              <Button
                type="button"
                variant={formData.propertyType === "commercial" ? "default" : "outline"}
                aria-pressed={formData.propertyType === "commercial"}
                size="sm"
                className="flex-1 min-w-[80px]"
                onClick={() => handleInputChange("propertyType", "commercial")} aria-invalid={!!errors.propertyType} aria-describedby={errors.propertyType?'inquiry-propertyType-error':undefined}
              >
                Commercial
              </Button>
              <Button
                type="button"
                variant={formData.propertyType === "industrial" ? "default" : "outline"}
                aria-pressed={formData.propertyType === "industrial"}
                size="sm"
                className="flex-1 min-w-[80px]"
                onClick={() => handleInputChange("propertyType", "industrial")} aria-invalid={!!errors.propertyType} aria-describedby={errors.propertyType?'inquiry-propertyType-error':undefined}
              >
                Industrial
              </Button>
            </div>
            {errors.propertyType&&<p id="inquiry-propertyType-error" role="alert" className="text-sm text-destructive">{errors.propertyType}</p>}
          </div>

          {/* Conditional BHK Multi-Select (Residential) */}
          {formData.propertyType === "residential" && (
            <div className="space-y-2" data-inquiry-field="bhk">
              <MultiSelectDropdown
                id="inquiry-bhk"
                label="BHK (Optional)"
                ariaLabel="BHK"
                placeholder="Any BHK"
                options={BHK_OPTIONS}
                selected={bhkSelections}
                displayText={formatBhkSelectionLabel(formData.bhk)}
                onChange={next => handleInputChange("bhk", serializeBhkSelections(next))}
                open={openMenu === "bhk"}
                onToggle={() => setOpenMenu(openMenu === "bhk" ? null : "bhk")}
                onClose={() => setOpenMenu(null)}
              />
            </div>
          )}

          {/* Conditional Structure Multi-Select (Commercial / Industrial) */}
          {(formData.propertyType === "commercial" || formData.propertyType === "industrial") && (
            <div className="space-y-2" data-inquiry-field="structure">
              <MultiSelectDropdown
                id="inquiry-structure"
                label="Structure (Optional)"
                ariaLabel="Structure"
                placeholder="Any Type"
                options={structureOptions.map(option => ({ value: option, label: option }))}
                selected={structureSelections}
                displayText={structureDisplayText}
                onChange={next => handleInputChange("structure", next.join(","))}
                open={openMenu === "structure"}
                onToggle={() => setOpenMenu(openMenu === "structure" ? null : "structure")}
                onClose={() => setOpenMenu(null)}
              />
            </div>
          )}

          <div className="space-y-2" data-inquiry-field="location">
            <Label htmlFor="inquiry-location" className="text-sm font-medium">Location<span className="text-destructive" aria-hidden="true"> *</span></Label>
            <Input id="inquiry-location" name="location" type="text" required maxLength={160}
              placeholder="Enter city or preferred locality" value={formData.location}
              onChange={(e) => handleInputChange("location", e.target.value)}
              className="h-9" aria-invalid={!!errors.location} aria-describedby={errors.location?'inquiry-location-error':undefined}/>
            {errors.location&&<p id="inquiry-location-error" role="alert" className="text-sm text-destructive">{errors.location}</p>}
          </div>

          {/* Name */}
          <div className="space-y-2" data-inquiry-field="name">
            <Label htmlFor="name" className="text-sm font-medium">Name{alwaysShowCallback&&<span className="text-destructive" aria-hidden="true"> *</span>}</Label>
            <Input
              id="name"
              type="text"
              placeholder="Enter your name"
              value={formData.name}
              onChange={(e) => handleInputChange("name", e.target.value)}
              className="h-9"
              maxLength={100} aria-invalid={!!errors.name} aria-describedby={errors.name?'inquiry-name-error':undefined}
            />
            {errors.name&&<p id="inquiry-name-error" role="alert" className="text-sm text-destructive">{errors.name}</p>}
          </div>

          {/* Email */}
          <div className="space-y-2" data-inquiry-field="email">
            <Label htmlFor="email" className="text-sm font-medium">Email ID{alwaysShowCallback&&<span className="text-destructive" aria-hidden="true"> *</span>}</Label>
            <Input
              id="email"
              type="email"
              placeholder="Enter your email"
              value={formData.email}
              onChange={(e) => handleInputChange("email", e.target.value)}
              className="h-9" aria-invalid={!!errors.email} aria-describedby={errors.email?'inquiry-email-error':undefined}
            />
            {errors.email&&<p id="inquiry-email-error" role="alert" className="text-sm text-destructive">{errors.email}</p>}
          </div>

          {/* Mobile */}
          <div className="space-y-2" data-inquiry-field="mobile">
            <Label htmlFor="mobile" className="text-sm font-medium">Mobile No.{alwaysShowCallback&&<span className="text-destructive" aria-hidden="true"> *</span>}</Label>
            <Input
              id="mobile"
              type="tel"
              placeholder="10-digit mobile number"
              value={formData.mobile}
              inputMode="numeric" autoComplete="tel-national" maxLength={10}
              onChange={(e) => handleInputChange("mobile", e.target.value.replace(/\D/g,'').slice(0,10))}
              className="h-9" aria-invalid={!!errors.mobile} aria-describedby={errors.mobile?'inquiry-mobile-error':undefined}
            />
            {errors.mobile&&<p id="inquiry-mobile-error" role="alert" className="text-sm text-destructive">{errors.mobile}</p>}
          </div>

          {/* Request Visit Checkbox */}
          {!alwaysShowCallback&&<><div className="flex items-center space-x-2">
            <Checkbox
              id="requestVisit"
              checked={formData.requestVisit}
              onCheckedChange={(checked) => handleInputChange("requestVisit", checked as boolean)}
            />
            <Label htmlFor="requestVisit" className="text-sm font-medium cursor-pointer">
              Preferred Visit / Callback Time (Optional)
            </Label>
          </div>
          {formData.requestVisit&&<p className="text-xs text-muted-foreground">This is a preference for our team to discuss with you; it does not schedule a confirmed visit.</p>}</>}

          {/* Date & Time - Show only if request visit is checked */}
          {(alwaysShowCallback||formData.requestVisit) && (
            <div className="space-y-2" data-inquiry-field="callback">
              {alwaysShowCallback&&<p className="text-sm font-medium">Callback Date &amp; Time</p>}
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="visitDate" className="text-sm font-medium">Date</Label>
                <DatePicker id="visitDate"
                  value={formData.visitDate}
                  onChange={(value) => handleInputChange("visitDate", value)}
                  min={indiaCalendarDate()}
                  className="h-9" aria-invalid={!!errors.visitDate} aria-describedby={errors.visitDate?'inquiry-visitDate-error':undefined}
                />
                {errors.visitDate&&<p id="inquiry-visitDate-error" role="alert" className="text-sm text-destructive">{errors.visitDate}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="visitTime" className="text-sm font-medium">Time</Label>
                <Select value={formData.visitTime} onValueChange={(value) => handleInputChange("visitTime", value)}>
                  <SelectTrigger id="visitTime" data-field="visitTime" className="h-9" aria-invalid={!!errors.visitTime} aria-describedby={errors.visitTime?'inquiry-visitTime-error':undefined}>
                    <SelectValue placeholder="Select time" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="09:00 AM">09:00 AM</SelectItem>
                    <SelectItem value="10:00 AM">10:00 AM</SelectItem>
                    <SelectItem value="11:00 AM">11:00 AM</SelectItem>
                    <SelectItem value="12:00 PM">12:00 PM</SelectItem>
                    <SelectItem value="01:00 PM">01:00 PM</SelectItem>
                    <SelectItem value="02:00 PM">02:00 PM</SelectItem>
                    <SelectItem value="03:00 PM">03:00 PM</SelectItem>
                    <SelectItem value="04:00 PM">04:00 PM</SelectItem>
                    <SelectItem value="05:00 PM">05:00 PM</SelectItem>
                    <SelectItem value="06:00 PM">06:00 PM</SelectItem>
                  </SelectContent>
                </Select>
                {errors.visitTime&&<p id="inquiry-visitTime-error" role="alert" className="text-sm text-destructive">{errors.visitTime}</p>}
              </div>
            </div>
            </div>
          )}

          {/* Submit Button */}
          <Button
            type="submit"
            className="w-full mt-4"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Submitting...
              </>
            ) : (
              <>
                <Send className="h-4 w-4 mr-2" />
                Submit Inquiry
              </>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};

export default GeneralInquiryForm;
