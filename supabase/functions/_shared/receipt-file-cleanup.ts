import type {SupabaseClient} from 'npm:@supabase/supabase-js@2';
export async function cleanupReceiptFiles(db:SupabaseClient,receiptId?:string,userId?:string){
 let query=db.from('receipt_file_deletions').select('id,bucket,path').order('created_at').limit(25);
 if(receiptId)query=query.eq('receipt_id',receiptId);if(userId)query=query.eq('created_by',userId);
 const {data,error}=await query;if(error)throw error;
 for(const job of data||[]){
  const removed=await db.storage.from(job.bucket).remove([job.path]);
  if(removed.error){await db.from('receipt_file_deletions').update({last_error:removed.error.message}).eq('id',job.id);continue;}
  const result=await db.from('receipt_file_deletions').delete().eq('id',job.id);if(result.error)throw result.error;
 }
 let remaining=db.from('receipt_file_deletions').select('id',{count:'exact',head:true});
 if(receiptId)remaining=remaining.eq('receipt_id',receiptId);if(userId)remaining=remaining.eq('created_by',userId);
 const pending=await remaining;if(pending.error)throw pending.error;return pending.count||0;
}
