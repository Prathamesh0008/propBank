const selector='input,select,textarea,button[role="combobox"],button[role="checkbox"],button[role="radio"],button[aria-pressed]';
export function visibleFormControl(control:HTMLElement){return !control.matches(':disabled,[disabled],[readonly],[aria-disabled="true"],input[type="hidden"]')&&!control.closest?.('[hidden],[aria-hidden="true"]')&&(!control.getClientRects||control.getClientRects().length>0);}
export function focusInvalidControl(control:HTMLElement|null|undefined){
  if(!control||!visibleFormControl(control))return;
  if(control.style)control.style.scrollMarginTop='112px';
  const reduced=typeof window==='undefined'||!window.matchMedia||window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  control.scrollIntoView({block:'center',behavior:reduced?'auto':'smooth'});control.focus({preventScroll:true});
}
export function formControls(root:ParentNode){return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(visibleFormControl);}
function resolveControl(root:ParentNode,name:string){
  return formControls(root).find(control=>control.getAttribute('name')===name||control.id===name||control.getAttribute('data-field')===name||control.closest('[data-field]')?.getAttribute('data-field')===name);
}
let messageId=0;
/** Progressive feedback only: never changes values, validity rules or submission handlers. */
export function showFieldErrors(root:HTMLElement,errors:Record<string,string>,focus=true){
  for(const [name,message]of Object.entries(errors)){
    if(!message)continue;const control=resolveControl(root,name);if(!control)continue;
    control.setAttribute('aria-invalid','true');control.setAttribute('data-form-error','true');
    const managed=(control.getAttribute('aria-describedby')||'').split(/\s+/).map(id=>root.ownerDocument.getElementById(id)).find(node=>node&&(/error|message/.test(node.id)||node.getAttribute('role')==='alert'));
    let id=control.getAttribute('data-form-error-id')||managed?.id;if(!id)id='form-feedback-'+(++messageId);control.setAttribute('data-form-error-id',id);
    let node=root.ownerDocument.getElementById(id);if(!node){node=root.ownerDocument.createElement('p');node.id=id;node.setAttribute('data-form-field-message','true');node.className='text-sm text-destructive';control.setAttribute('data-form-error-owned','true');(control.closest('[role="group"][data-field]')||control).insertAdjacentElement('afterend',node);}
    if(!managed)node.textContent=message;const described=new Set((control.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));described.add(id);control.setAttribute('aria-describedby',[...described].join(' '));
  }
  summarizeFormErrors(root);if(focus)focusFirstFormError(root);
}
export function clearFieldFeedback(control:HTMLElement){
  if(!control.hasAttribute('data-form-error'))return;const id=control.getAttribute('data-form-error-id');if(id&&control.hasAttribute('data-form-error-owned'))control.ownerDocument.getElementById(id)?.remove();
  control.setAttribute('aria-describedby',(control.getAttribute('aria-describedby')||'').split(/\s+/).filter(value=>value&&value!==id).join(' '));control.removeAttribute('data-form-error');control.removeAttribute('data-form-error-id');control.removeAttribute('data-form-error-owned');control.removeAttribute('aria-invalid');
}
export function summarizeFormErrors(root:HTMLElement){
  const controls=Array.from(new Map(formControls(root).filter(c=>c.getAttribute('aria-invalid')==='true').map(c=>[c.closest('[role="group"][data-field]')||c,c])).values());let summary=root.querySelector<HTMLElement>('[data-form-error-summary]');
  if(controls.length<2){summary?.remove();return;}if(!summary){summary=root.ownerDocument.createElement('p');summary.setAttribute('data-form-error-summary','true');summary.setAttribute('role','alert');summary.className='text-sm text-destructive';root.prepend(summary);}summary.textContent=String(controls.length)+' fields need attention. Review the messages below.';
}
export function focusFirstFormError(root:HTMLElement){focusInvalidControl(formControls(root).find(c=>c.getAttribute('aria-invalid')==='true'));}

export function scheduleFormFeedback(root:HTMLElement){const run=()=>{summarizeFormErrors(root);focusFirstFormError(root);};if(typeof requestAnimationFrame==='function')requestAnimationFrame(run);else run();}
