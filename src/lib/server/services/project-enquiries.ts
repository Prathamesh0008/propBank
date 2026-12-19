import 'server-only';
import {randomUUID} from 'node:crypto';
import {indianMobile} from '@/lib/indian-phone';
import {getDatabase} from '../firestore';
import {ApiError,jsonResponse} from '../http';
import {readObject} from './domain-contracts';
import {publicProject} from './public-projects';
import {persistInquiry} from './enquiry-protection';
import {brandedEmail,dispatchEmailOutbox,type TransactionalEmailEvent} from './transactional-email';
import {escapeHtml} from './property-effects';

export async function enquireProject(request:Request,id:string){
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(id))throw new ApiError(404,'Project unavailable');
 const input=await readObject(request,8192);if(Object.keys(input).some(k=>!['name','phone','email','message','type','configurationId'].includes(k)))throw new ApiError(400,'Check enquiry details');
 const name=typeof input.name==='string'?input.name.trim():'',phone=indianMobile(input.phone),email=typeof input.email==='string'?input.email.trim().toLowerCase():'',message=typeof input.message==='string'?input.message.trim():'',type=typeof input.type==='string'?input.type:'',configurationId=typeof input.configurationId==='string'?input.configurationId:'';
 if(!name||name.length>100||!phone||email.length>320||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||message.length>2000||!['contact','callback','visit','brochure'].includes(type)||configurationId.length>100)throw new ApiError(400,'Check your enquiry details');
 const ref=getDatabase().collection('new_projects').doc(id),snapshot=await ref.get(),project=snapshot.exists?publicProject(id,snapshot.data()||{}):null;if(!project)throw new ApiError(404,'Project unavailable');
 const configuration=configurationId?project.configurations.find(c=>c.id===configurationId):null;if(configurationId&&!configuration)throw new ApiError(400,'Selected configuration is unavailable');
 const labels:Record<string,string>={contact:'Contact PropBank',callback:'Request callback',visit:'Request site visit',brochure:'Request brochure'},summary=[labels[type],configuration?`Configuration: ${configuration.unitType}`:'',message].filter(Boolean).join('\n'),recordId=randomUUID(),now=new Date();
 const data={id:recordId,type:'property_enquiry',source:'project_enquiry',title:'Project enquiry',message:summary,propertyId:id,propertyTitle:project.name,propertyAddress:[project.location.locality,project.location.city].filter(Boolean).join(', '),userName:name,userPhone:phone,userEmail:email,inquiryType:type,propertyType:configurationId,projectId:id,configurationId,timestamp:now,createdAt:now,updatedAt:now,isRead:false,priority:'medium'};
 const lines=[['Project',project.name],['Project reference',id],['Request',labels[type]],['Configuration',configuration?.unitType||''],['Name',name],['Mobile',phone],['Email',email],['Message',message]].filter(([,value])=>value);
 const content=brandedEmail('New project enquiry',lines.map(([label,value])=>`<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`).join(''),lines.map(([label,value])=>`${label}: ${value}`).join('\n'),{label:'Open enquiry inbox',path:'/admin?tab=enquiries'});
 const event:TransactionalEmailEvent={eventType:'enquiry.project_created',eventId:`${recordId}:created`,recipientRole:'admin',recipientEmail:process.env.ADMIN_EMAIL,propertyId:id,recordId,templateId:'project-enquiry',templateVersion:1,subject:`New Project Enquiry — ${project.name}`,...content,idempotencyKey:`enquiry:property:${recordId}:admin`};
 const revision=JSON.stringify(project);const saved=await persistInquiry(request,data,Date.now(),[event],async tx=>{const current=(await tx.get(ref)).data(),visible=current?publicProject(id,current):null;if(!visible)throw new ApiError(404,'Project unavailable');if(JSON.stringify(visible)!==revision)throw new ApiError(409,'Project details changed. Refresh before sending your enquiry.');});
 if(!saved.duplicate)dispatchEmailOutbox([event]);return jsonResponse({success:true,duplicate:saved.duplicate},saved.duplicate?200:201);
}
