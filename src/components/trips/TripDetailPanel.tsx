// src/components/trips/TripDetailPanel.tsx
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Button } from '../Button';
import { useApp } from '../../contexts/AppContext';
import type {TripClosingReadiness} from '../../utils/tripReadiness';
import { TripAllowances } from '../../features/travel/TripAllowances';

import { downloadTripPdf, loadTripRows, TripExpenseRow, TripRowLike } from '../../utils/tripPdf';
import { TripReceiptForm, type Currency } from './TripReceiptForm';
import { TripReceiptsTable } from './TripReceiptsTable';

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

// DB-allowed statuses: draft, submitted, filed
function isReadOnlyStatus(s: string | null | undefined) {
  return s !== 'draft';
}

export function TripDetailPanel(props: {
  open: boolean;
  workspaceId: string;
  tripId: string;
  trip: TripRowLike | null;
  onClose: () => void;
  onTripUpdated?: (patch: Partial<TripRowLike> & { id: string }) => void;
}) {
  const {workspace,accounts,vatCodes,workspaceSettings}=useApp();
  const { open, workspaceId, tripId, trip, onClose, onTripUpdated } = props;

  const loadVersion=useRef(0);
  const [rows, setRows] = useState<TripExpenseRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [date, setDate] = useState(todayISO());
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<Currency>('AED');
  const [desc, setDesc] = useState('');
  const [category,setCategory]=useState('other');
  const [accountId,setAccountId]=useState(''),[vatCodeId,setVatCodeId]=useState('');
  const [loadError,setLoadError]=useState('');
  const [readiness,setReadiness]=useState<TripClosingReadiness|null>(null),[checkError,setCheckError]=useState('');

  const [saving, setSaving] = useState(false);
  const [editingId,setEditingId]=useState<string|null>(null);
  const [editingExpected,setEditingExpected]=useState<Record<string,unknown>|null>(null);
  const formRef=useRef<HTMLDivElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const status = trip?.status ?? 'draft';
  const readOnly = isReadOnlyStatus(status);

  const canClose=status==='draft'||status==='submitted';
  const hasUnsavedReceipt=!!editingId||!!amount.trim()||!!merchant.trim()||!!desc.trim();
  const leaveTrip=()=>{if(hasUnsavedReceipt&&!window.confirm('Discard the unsaved receipt details? Saved receipts and the trip draft will be kept.'))return;onClose();};

  useEffect(()=>{
    if(!open||!hasUnsavedReceipt)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[open,hasUnsavedReceipt]);

  useEffect(() => {
    if (open && tripId) void load();
    return()=>{loadVersion.current++;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tripId, workspaceId]);

  useEffect(() => {
    if (!open) return;
    setEditingId(null);setEditingExpected(null);
    setDate(todayISO());
    setMerchant('');
    setAmount('');
    setCurrency(workspace?.country==='AT'?'EUR':'AED');
    setCategory('other');
    setAccountId(workspaceSettings?.default_expense_account_id||'');
    setVatCodeId(vatCodes.find(code=>code.code==='OOS'&&code.applies_to!=='sales')?.id||'');
    setDesc('');
  }, [open, tripId, workspaceId]);

  const load = async () => {
    if (!workspaceId || !tripId) return;

    setLoading(true);

    setLoadError('');setReadiness(null);setCheckError('');const request=++loadVersion.current;
    try{const [data,checks]=await Promise.all([loadTripRows(workspaceId,tripId),supabase.rpc('trip_closing_readiness',{p_trip_id:tripId})]);if(request===loadVersion.current){setRows(data);if(checks.error)setCheckError('Closing checks are unavailable. Refresh checks before closing.');else setReadiness(checks.data as TripClosingReadiness);}}catch(error){if(request===loadVersion.current){setRows([]);setLoadError(error instanceof Error?error.message:'Could not load trip expenses.');}}finally{if(request===loadVersion.current)setLoading(false);}
  };

  const cancelEdit=()=>{setEditingId(null);setEditingExpected(null);setAmount('');setMerchant('');setDesc('');};
  const editExpense=async(row:TripExpenseRow)=>{
    if(readOnly||saving)return;
    setSaving(true);const version=loadVersion.current;
    try{
      const {data,error}=await supabase.from('trip_expenses').select('*').eq('id',row.trip_expense_id).eq('workspace_id',workspaceId).eq('trip_id',tripId).single();
      if(error)throw error;if(version!==loadVersion.current)return;
      if(data.allowance_kind)return alert('Edit calculated allowances in Daily and overnight allowances.');
      setEditingId(data.id);setEditingExpected(Object.fromEntries(['expense_date','merchant','description','gross_amount','currency','account_id','vat_code_id','expense_category'].map(key=>[key,data[key]])));
      setDate(data.expense_date);setMerchant(data.merchant||'');setDesc(data.description||'');setAmount(String(data.gross_amount));setCurrency(data.currency as Currency);setAccountId(data.account_id||'');setVatCodeId(data.vat_code_id||'');setCategory(data.expense_category||'other');
      formRef.current?.scrollIntoView({behavior:'smooth',block:'start'});
    }catch(error){alert(error instanceof Error?error.message:'Could not open this receipt.');}finally{setSaving(false);}
  };

  const add = async () => {
    if (readOnly) return;

    const amt = Number(amount);
    if(!accountId||!vatCodeId)return alert('Choose an expense account and VAT classification.');
    if (!amount || !Number.isFinite(amt) || amt <= 0) return alert('Valid amount required');

    setSaving(true);

    const values={expense_date:date,merchant:merchant||null,description:desc||null,gross_amount:amt,expense_category:category,account_id:accountId,vat_code_id:vatCodeId,currency};
    const {error}=editingId
      ?await supabase.rpc('edit_trip_expense',{p_id:editingId,p_expected:editingExpected,p_data:values})
      :await supabase.from('trip_expenses').insert({...values,workspace_id:workspaceId,trip_id:tripId,status:'draft'});

    if (error) {
      console.error(error);
      alert(error.message);
      setSaving(false);
      return;
    }

    cancelEdit();
    await load();

    setSaving(false);
  };

  const closeTrip=async()=>{
    if(!canClose||hasUnsavedReceipt||!readiness?.ready)return;
    if(!window.confirm('Close this trip? Its receipts and expense summary will be locked, and unposted trip expenses will be posted.'))return;
    setSubmitting(true);
    try{const {error}=await supabase.rpc('close_trip',{p_trip_id:tripId});if(error)throw error;onTripUpdated?.({id:tripId,status:'filed'});await load();}
    catch(error){alert(error instanceof Error?error.message:'Could not close the trip. It remains open if posting failed.');}
    finally{setSubmitting(false);}
  };

  const downloadPdf = async () => {
    try {
      setDownloading(true);
      await downloadTripPdf({ workspaceId, tripId, trip, rows });
    } catch (e: any) {
      console.error(e);
      alert(e?.message ?? String(e));
    } finally {
      setDownloading(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="trip-details-title">
      <div className="absolute inset-0 w-full h-full bg-white flex flex-col overflow-hidden">
        <div className="px-4 py-4 sm:px-6 border-b bg-white shrink-0 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div id="trip-details-title" className="text-xl font-semibold text-gray-900 break-words">{trip?.name ?? 'Trip'}</div>
            <div className="text-sm text-gray-600 mt-1">
              {trip?.start_date ? new Date(trip.start_date).toLocaleDateString() : '-'} {' - '}
              {trip?.end_date ? new Date(trip.end_date).toLocaleDateString() : '-'}
            </div>
            <div className="text-xs text-gray-500 mt-1">
              Status: <span className="font-medium">{status==='draft'?'OPEN':status==='filed'?'CLOSED':'READY TO CLOSE'}</span>
              {readOnly ? ' (read-only)' : ''}
            </div>
          </div>

          <div className="shrink-0 flex flex-wrap items-center gap-2 md:justify-end">
            <Button variant="secondary" onClick={leaveTrip}>
              Back to trips
            </Button>

            <Button variant="secondary" onClick={downloadPdf} disabled={downloading||loading||!!loadError}>
              {downloading ? 'Preparing…' : 'Download PDF'}
            </Button>

            {canClose&&<Button onClick={closeTrip} disabled={submitting||saving||loading||!!loadError||hasUnsavedReceipt||!readiness?.ready}>{submitting?'Closing…':'Close trip'}</Button>}

          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto bg-gray-50 px-4 py-5 sm:px-6 space-y-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <p className="rounded-lg bg-blue-50 p-3 text-sm">Entire trip allocated to <strong>{workspace?.legal_name}</strong>. Receipts booked in the receipt inbox appear here without being posted twice.</p>
          {!readOnly&&<p className="text-sm text-gray-600">This trip is saved as a draft. Add receipt or Save changes saves each receipt immediately; typing is not autosaved. Close trip locks the saved receipts and final summary.</p>}
          {hasUnsavedReceipt&&<p role="status" className="text-sm text-amber-900">Unsaved receipt details. Save this receipt or discard its changes before leaving or closing the trip.</p>}
          {loadError&&<p role="alert" className="text-red-700">{loadError}</p>}
          <div className={`grid items-start gap-5 lg:gap-6 ${readOnly?'grid-cols-1':'grid-cols-1 lg:grid-cols-[minmax(340px,1.15fr)_minmax(0,1fr)]'}`}>
          {!readOnly&&<div ref={formRef} className="min-w-0 lg:sticky lg:top-0 lg:max-h-[calc(100dvh-12rem)] lg:overflow-y-auto"><TripReceiptForm
            editing={!!editingId} onCancelEdit={cancelEdit} dirty={hasUnsavedReceipt}
            locked={readOnly||saving||submitting}
            accounts={accounts} codes={vatCodes} accountId={accountId} vatCodeId={vatCodeId} onAccountChange={setAccountId} onVatCodeChange={setVatCodeId} reportingCurrency={workspace?.base_currency||''}
            date={date}
            merchant={merchant}
            amount={amount}
            currency={currency}
            desc={desc}
            saving={saving}
            category={category}
            onCategoryChange={setCategory}
            onChange={(patch) => {
              if (patch.date !== undefined) setDate(patch.date);
              if (patch.merchant !== undefined) setMerchant(patch.merchant);
              if (patch.amount !== undefined) setAmount(patch.amount);
              if (patch.currency !== undefined) setCurrency(patch.currency);
              if (patch.desc !== undefined) setDesc(patch.desc);
            }}
            onAdd={add}
          /></div>}

            <section aria-label="Saved trip receipts" className="min-w-0 rounded-xl bg-white shadow-sm">
          <TripReceiptsTable
            loading={loading}
            readiness={readiness} checkError={checkError} onRefresh={()=>void load()}
            editable={!readOnly&&!saving&&!submitting} onEdit={editExpense}
            rows={rows}
            reportingCurrency={workspace?.base_currency||''}
          />
            </section>

          </div>
          <details id="trip-allowances" className="rounded-xl border bg-white p-4 sm:p-5">
            <summary className="cursor-pointer font-semibold min-h-11 py-2">Daily and overnight allowances</summary>
            <div className="pt-4"><TripAllowances tripId={tripId} readOnly={readOnly} onUpdated={load}/></div>
          </details>

          {readOnly && <div className="text-sm text-gray-600">This trip is closed or submitted. Its receipts and expense summary are locked.</div>}
        </div>
      </div>
    </div>
  );
}