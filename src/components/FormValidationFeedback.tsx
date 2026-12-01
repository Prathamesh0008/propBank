"use client";
import {useEffect} from 'react';
import {clearFieldFeedback,focusFirstFormError,showFieldErrors,summarizeFormErrors,visibleFormControl} from '@/lib/form-feedback';
/** Enhance native validation and existing aria-invalid forms without changing their rules. */
export default function FormValidationFeedback(){
  useEffect(()=>{
    const pending=new Map<HTMLElement,number>(),nativeErrors=new Map<HTMLElement,Record<string,string>>();
    const schedule=(root:HTMLElement)=>{if(pending.has(root))return;pending.set(root,requestAnimationFrame(()=>{pending.delete(root);const errors=nativeErrors.get(root);nativeErrors.delete(root);if(errors)showFieldErrors(root,errors,false);summarizeFormErrors(root);focusFirstFormError(root);}));};
    const invalid=(event:Event)=>{const field=event.target as HTMLInputElement,form=field.form;if(!form||!visibleFormControl(field))return;event.preventDefault();if(!field.id)field.id='invalid-'+crypto.randomUUID();nativeErrors.set(form,{...nativeErrors.get(form),[field.name||field.id]:field.validationMessage});schedule(form);};
    const submit=(event:Event)=>{const form=event.target as HTMLFormElement;if(form.tagName==='FORM')schedule(form);};
    const input=(event:Event)=>{const field=event.target as HTMLElement;if(!field.hasAttribute('data-form-error'))return;if(field.matches('input,select,textarea,[role="combobox"],[role="checkbox"]')){clearFieldFeedback(field);const form=field.closest<HTMLElement>('form,[data-form-validation-root]');if(form)summarizeFormErrors(form);}};
    const click=(event:Event)=>{const button=(event.target as HTMLElement).closest('button[aria-pressed]');const group=button?.closest('[role="group"]');if(group){group.querySelectorAll<HTMLElement>('[data-form-error]').forEach(clearFieldFeedback);const form=group.closest('form');if(form)summarizeFormErrors(form);}};
    document.addEventListener('click',click,true);document.addEventListener('invalid',invalid,true);document.addEventListener('submit',submit,true);document.addEventListener('input',input,true);document.addEventListener('change',input,true);
    return()=>{document.removeEventListener('click',click,true);document.removeEventListener('invalid',invalid,true);document.removeEventListener('submit',submit,true);document.removeEventListener('input',input,true);document.removeEventListener('change',input,true);pending.forEach(cancelAnimationFrame);nativeErrors.clear();};
  },[]);return null;
}
