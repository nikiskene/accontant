// Executed only after the user types DELETE and taps Request account deletion.
let session;
for(let i=0;i<localStorage.length;i++){
 const key=localStorage.key(i);
 if(key.startsWith('sb-')&&key.endsWith('-auth-token')){try{const value=JSON.parse(localStorage.getItem(key));if(value?.access_token){session=value;break;}}catch(_){}}
}
if(!session)return {error:'Sign in again before requesting account deletion.'};
// Use the authenticated Supabase client configuration already used by the page.
// This fixed RPC endpoint does not accept a user/account ID from the caller.
const endpoint='https://ndktajhxihahgfdcsuij.supabase.co/functions/v1/samly-apple-subscription';
const response=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'delete-account'})});
if(!response.ok)return {error:'The deletion request is not available yet. Contact admin@iacy.com or try again later.'};
return await response.json();
