import { Environment, SignedDataVerifier } from 'npm:@apple/app-store-server-library@3.1.0';
import { appleRoots } from './samly-apple-roots.ts';
export const productID = 'cc.samly.app.monthly';
export const bundleID = 'cc.samly.app';
export const ready = () => /^\d+$/.test(Deno.env.get('SAMLY_APPLE_APP_ID') || '');
export async function verifyApple(signed: string, notification = false) {
 if (!ready()) throw new Error('Apple app ID is not configured');
 for (const environment of [Environment.PRODUCTION,Environment.SANDBOX]) {
  try {
   const verifier = new SignedDataVerifier(appleRoots,true,environment,bundleID,environment===Environment.PRODUCTION?Number(Deno.env.get('SAMLY_APPLE_APP_ID')):undefined);
   const decoded = notification ? await verifier.verifyAndDecodeNotification(signed) : await verifier.verifyAndDecodeTransaction(signed);
   return { decoded, environment, verifier };
  } catch { /* Never trust unverified payload fields to choose the environment. */ }
 }
 throw new Error('Apple signature could not be verified');
}
export function transactionRecord(tx: any, environment: string) {
 if (tx.productId!==productID || tx.bundleId!==bundleID || !tx.originalTransactionId || !/^[0-9a-f-]{36}$/i.test(tx.appAccountToken||'') || !Number.isFinite(tx.expiresDate) || !Number.isFinite(tx.signedDate)) throw new Error('Invalid Samly transaction');
 if(tx.signedDate>Date.now()+300000) throw new Error('Future transaction timestamp');
 return {p_account_id:tx.appAccountToken.toLowerCase(),p_environment:environment,p_original_transaction_id:tx.originalTransactionId,p_product_id:tx.productId,
 p_status:tx.revocationDate?'revoked':tx.expiresDate>Date.now()?'active':'expired',p_expires_at:new Date(tx.expiresDate).toISOString(),p_signed_at:new Date(tx.signedDate).toISOString()};
}
export function reply(body: unknown, status=200) { return Response.json(body,{status,headers:{'Cache-Control':'no-store','Access-Control-Allow-Origin':'https://samly.cc','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS'}}); }
