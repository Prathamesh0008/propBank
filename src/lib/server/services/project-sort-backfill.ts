import 'server-only';
import {requireUser} from '../auth';
import {requireAdmin} from '../permissions';
import {getDatabase} from '../firestore';
import {ApiError,jsonResponse} from '../http';
import {readObject} from './domain-contracts';
import {publicProject} from './public-projects';
import {projectSortKeys} from '@/lib/project-sort-index';

/** Admin-only, bounded and restartable. Dry-run never writes. Run only after all
 * older project writers have drained; they do not maintain these index keys. */
export async function backfillProjectSortIndex(request:Request){
 const user=await requireUser(request);requireAdmin(user);const input=await readObject(request,4096);
 if(Object.keys(input).some(k=>!['apply','cursor'].includes(k))||input.apply!==undefined&&typeof input.apply!=='boolean'||input.cursor!==undefined&&(typeof input.cursor!=='string'||input.cursor&&!/^[A-Za-z0-9_-]{1,100}$/.test(input.cursor)))throw new ApiError(400,'Invalid backfill request');
 const db=getDatabase(),meta=db.collection('siteSettings').doc('project_sort_index_v1'),state=(await meta.get()).data()||{};
 if(input.apply===true&&state.ready===true)throw new ApiError(409,'Project sort index is already active');
 const cursor=input.apply===true?String(state.cursor||''):String(input.cursor||'');
 let query:FirebaseFirestore.Query=db.collection('new_projects').orderBy('__name__').limit(25);if(cursor)query=query.startAfter(cursor);
 const snapshot=await query.get();let eligible=0,skipped=0;const invalidPublished:string[]=[];
 for(const doc of snapshot.docs){const raw=doc.data(),visible=publicProject(doc.id,raw);if(!visible){skipped++;if(raw.status==='published')invalidPublished.push(doc.id);}else eligible++;}
 if(input.apply===true&&invalidPublished.length)throw new ApiError(409,'Published projects require review before indexing: '+invalidPublished.join(', '));
 if(input.apply===true)for(const doc of snapshot.docs)await db.runTransaction(async tx=>{const current=await tx.get(doc.ref),raw=current.data(),item=raw?publicProject(doc.id,raw):null;if(raw?.status==='published'&&!item)throw new ApiError(409,'Published project requires review before indexing: '+doc.id);if(item)tx.update(doc.ref,projectSortKeys(doc.id,item));});
 const next=snapshot.docs.length===25?snapshot.docs[24].id:'';
 if(input.apply===true)await db.runTransaction(async tx=>{const fresh=(await tx.get(meta)).data()||{};if(fresh.ready===true||String(fresh.cursor||'')!==cursor)throw new ApiError(409,'Backfill advanced concurrently; retry');tx.set(meta,{cursor:next,ready:!next,updatedAt:new Date(),updatedBy:user.uid},{merge:true});});
 return jsonResponse({success:true,dryRun:input.apply!==true,scanned:snapshot.docs.length,eligible,skipped,invalidPublished,nextCursor:next,complete:!next});
}
