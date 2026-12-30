import { supabase } from '../../lib/supabase';
import { BankTransaction } from '../../lib/types';

export type BankAccountRow = { id: string; name?: string | null };
export type TabKey = 'unreconciled' | 'matched' | 'private' | 'excluded';

export async function loadBankAccounts(workspaceId: string): Promise<BankAccountRow[]> {
  const { data, error } = await supabase
    .from('bank_accounts')
    .select('id,name')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return (data || []) as BankAccountRow[];
}

export async function loadBankTransactions(workspaceId: string, status: TabKey): Promise<BankTransaction[]> {
  const rows: BankTransaction[] = [];
  for (let offset=0;;offset+=1000) {
    const {data,error}=await supabase.from('bank_transactions').select('*')
      .eq('workspace_id',workspaceId).eq('status',status)
      .order('booked_date',{ascending:false}).order('id').range(offset,offset+999);
    if(error)throw error;
    rows.push(...(data||[]) as BankTransaction[]);
    if(!data||data.length<1000)return rows;
  }
}

export async function getDefaultTaxYearId(workspaceId: string): Promise<string> {
  const { data, error } = await supabase
    .from('tax_years')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('is_default', true)
    .single();

  if (error || !data?.id) throw new Error(`No default tax year set for workspace ${workspaceId}`);
  return data.id;
}

export async function getWorkspaceSettings(workspaceId: string) {
  const { data, error } = await supabase
    .from('workspace_settings')
    .select('default_bank_account_id,default_expense_account_id,default_vat_code_id,default_cost_center_id')
    .eq('workspace_id', workspaceId)
    .single();

  if (error) throw error;
  return data as {
    default_bank_account_id: string | null;
    default_expense_account_id: string | null;
    default_vat_code_id: string | null;
    default_cost_center_id: string | null;
  };
}

export async function upsertCounterparty(workspaceId: string, nameOrNull: string | null): Promise<string | null> {
  const name = (nameOrNull || '').trim();
  if (!name) return null;

  const alias_lc = name.toLowerCase();

  const { data: found } = await supabase
    .from('counterparties')
    .select('id')
    .eq('workspace_id', workspaceId)
    .eq('alias_lc', alias_lc)
    .limit(1);

  if (found && found.length > 0) return found[0].id;

  const { data: ins, error } = await supabase
    .from('counterparties')
    .insert([{ workspace_id: workspaceId, name, alias_lc }])
    .select('id')
    .single();

  if (error) throw error;
  return ins.id as string;
}

export async function setBankTxnStatus(workspaceId: string, bankTxnId: string, status: 'private' | 'excluded') {
  const { error } = await supabase
    .from('bank_transactions')
    .update({ status })
    .eq('id', bankTxnId)
    .eq('workspace_id', workspaceId);

  if (error) throw error;
}
export type MatchCandidate={kind:'transaction'|'payment'|'invoice'|'card_correction';id:string;date:string;label:string;amount:number;currency:string;score:number;payment_line_id?:string;payment_account_id?:string;payment_account_name?:string;receipt_id?:string|null};
export type StatementWorkRow={row_id:string;bank_transaction:BankTransaction|null;reconciliation:{target_type:string;transaction_id:string|null;category:string|null;note:string|null}|null;matches:MatchCandidate[]};
export function matchExplanation(candidate:MatchCandidate,bank:BankTransaction){
 const days=Math.abs(Math.round((Date.parse(candidate.date)-Date.parse(bank.booked_date))/86400000));
 const amount=Math.abs(Number(candidate.amount)-Number(bank.amount))<.005?'Exact amount':candidate.kind==='invoice'?'Partial invoice payment':'Check amount';
 return `${amount} · ${days===0?'same date':`${days} day${days===1?'':'s'} apart`} · ${candidate.currency}${candidate.kind==='card_correction'?' · recorded as credit card':''}`;
}
export async function statementWorkbench(statementId:string,accountId:string|null){
 const {data,error}=await supabase.rpc('get_statement_workbench',{p_import_id:statementId,p_account_id:accountId});
 if(!error&&Array.isArray(data)&&data.length)return {rows:data as StatementWorkRow[],matchingError:null as string|null};
 // A suggestion error must not hide valid bank rows or falsely report completion.
 const source=await supabase.from('bank_statement_rows').select('id,bank_transaction_id').eq('statement_import_id',statementId).order('row_order');
 if(source.error)throw source.error;
 const ids=[...new Set((source.data||[]).map(row=>row.bank_transaction_id).filter(Boolean))] as string[];
 const banks:BankTransaction[]=[],links:NonNullable<StatementWorkRow['reconciliation'] & {bank_transaction_id:string}>[]=[];
 for(let offset=0;offset<ids.length;offset+=100){
  const chunk=ids.slice(offset,offset+100);
  const [bankRows,reconciliations]=await Promise.all([
   supabase.from('bank_transactions').select('*').in('id',chunk),
   supabase.from('bank_reconciliations').select('bank_transaction_id,target_type,transaction_id,category,note').in('bank_transaction_id',chunk),
  ]);
  if(bankRows.error||reconciliations.error)throw bankRows.error||reconciliations.error;
  banks.push(...(bankRows.data||[]) as BankTransaction[]);links.push(...(reconciliations.data||[]));
 }
 return {rows:(source.data||[]).map(row=>({row_id:row.id,bank_transaction:banks.find(bank=>bank.id===row.bank_transaction_id)||null,reconciliation:links.find(link=>link.bank_transaction_id===row.bank_transaction_id)||null,matches:[]})) as StatementWorkRow[],matchingError:error?.message||'Matching suggestions did not load.'};
}

export function matchActionLabel(candidate:MatchCandidate){
 return candidate.kind==='card_correction'?'Change payment account to bank & match':candidate.kind==='invoice'?'Record this invoice payment':'Confirm match';
}
