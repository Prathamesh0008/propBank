import {SUPPORTING_DOCUMENT_TYPES} from './supporting-documents';
export const PROPERTY_DOCUMENT_TYPES=['Agreement','Receipt','Invoice','Certificate','Other','tds_report','payment_receipt',...Object.keys(SUPPORTING_DOCUMENT_TYPES)];
export function documentTypeLabel(type:string){return ({...SUPPORTING_DOCUMENT_TYPES,tds_report:'TDS report',payment_receipt:'Payment receipt',inspection_report:'Inspection report',service_attachment:'Service attachment'} as Record<string,string>)[type]||type;}
export function documentCategory(type:string){if(['Agreement','rental_agreement'].includes(type))return 'Agreements';if(type==='tds_report')return 'TDS Reports';if(['Receipt','Invoice','rent_receipt','payment_receipt'].includes(type))return 'Bills & Receipts';if(type==='inspection_report')return 'Inspection Reports';if(type==='service_attachment')return 'Service & Maintenance';if(['Certificate','property_supporting_document'].includes(type))return 'Property Documents';return 'Other Documents';}

// Presentation choices only. Stored and legacy document types remain unchanged.
export const DOCUMENT_UPLOAD_OPTIONS=[
  {value:'Agreement',label:'Agreement'},
  {value:'Receipt',label:'Receipt'},
  {value:'Invoice',label:'Invoice'},
  {value:'Certificate',label:'Certificate'},
  {value:'tds_report',label:'TDS Report'},
  {value:'inspection_report',label:'Inspection Report'},
  {value:'Other',label:'Other Document'},
] as const;
export function documentUploadType(type:string):string {
  return ({agreement:'Agreement',Agreement:'Agreement',rental_agreement:'Agreement',receipt:'Receipt',Receipt:'Receipt',payment_receipt:'Receipt',rent_receipt:'Receipt',other:'Other',Other:'Other',property_supporting_document:'Other'} as Record<string,string>)[type]||type;
}
export const RECEIPT_UPLOAD_OPTIONS=[{value:'Receipt',label:'General receipt'},{value:'payment_receipt',label:'Payment receipt'},{value:'rent_receipt',label:'Rent receipt'}] as const;
