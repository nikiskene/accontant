// src/components/trips/TripCreateModal.tsx

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Button } from '../Button';
import { Input } from '../Input';
import { Select } from '../Select';
import { useApp } from '../../contexts/AppContext';
import { AllowanceFields, type AllowanceInputs } from '../../features/travel/AllowanceFields';

type TripStatus = 'draft' | 'submitted' | 'filed';

type TripRow = {
  id: string;
  workspace_id: string;
  name: string;
  purpose: string | null;
  destination: string | null;
  start_date: string;
  end_date: string;
  default_cost_center_id: string | null;
  status: TripStatus;
  posted_batch_id: string | null;
  created_at: string;
};

function todayISO() {
  return new Date().toISOString().split('T')[0];
}

export function TripCreateModal(props: {
  open: boolean;
  workspaceId: string;
  onClose: () => void;
  onCreated: (trip: TripRow) => void;
}) {
  const { open, workspaceId, onClose, onCreated } = props;

  const {workspace,workspaceSettings,accounts,vatCodes}=useApp();
  const [allowanceAccount,setAllowanceAccount]=useState('');
  const [allowanceVat,setAllowanceVat]=useState('');
  const [allowances,setAllowances]=useState<AllowanceInputs>({});
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState(todayISO());

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    setName('');
    setPurpose('');
    setDestination('');
    setAllowances({lodging_mode:'actual_receipts'});

    const t = todayISO();
    setStartDate(t);
    setEndDate(t);

    setSaving(false);
    setErrorMsg(null);
  }, [open]);

  useEffect(()=>{
    if(!open)return;
    const code=workspace?.country==='AT'?(allowances.rate_key==='AT'?'7340':'7341'):'6430';
    const candidate=accounts.find(a=>a.is_active&&a.type==='expense'&&a.code===code);
    setAllowanceAccount(candidate?.id || workspaceSettings?.default_expense_account_id || '');
    setAllowanceVat(vatCodes.find(v=>v.code==='OOS'&&Number(v.vat_rate)===0&&v.applies_to!=='sales')?.id || '');
  },[open,workspace?.id,allowances.rate_key,accounts,vatCodes,workspaceSettings]);

  if (!open) return null;

  const validate = () => {
    if (allowances.eligible_business_trip&&(!allowanceAccount||!allowanceVat)) return 'Choose an allowance account and VAT classification.';
    if (!name.trim()) return 'Name is required.';
    if (!startDate) return 'Start date is required.';
    if (!endDate) return 'End date is required.';
    if (startDate > endDate) return 'Start date must be before (or equal to) end date.';
    return null;
  };

  const handleCreate = async () => {
    const v = validate();
    if (v) {
      setErrorMsg(v);
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    try {
      const {data,error}=await supabase.rpc('create_trip_with_allowances',{
        p_workspace_id:workspaceId,p_name:name.trim(),p_purpose:purpose.trim() || null,
        p_destination:destination.trim() || null,p_start_date:startDate,p_end_date:endDate,
        p_inputs:allowances,p_account_id:allowanceAccount || null,p_vat_code_id:allowanceVat || null,
      });

      if (error) throw error;

      onCreated(data as TripRow);
      onClose();
    } catch (e: any) {
      setErrorMsg(e?.message ?? String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        className="absolute inset-0 bg-black/30"
        onClick={onClose}
        aria-label="Close"
      />

      <div className="relative bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
        <div className="p-5 sm:p-6 border-b">
          <div className="text-xl font-semibold text-gray-900">New Trip</div>
          <div className="text-sm text-gray-600 mt-1">Create a trip with receipts and travel allowances.</div>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <p className="rounded-lg bg-blue-50 p-3 text-sm">Company: <strong>{workspace?.legal_name}</strong>. All expenses in this trip belong entirely to this entity. Select a different company before creating the trip if needed.</p>
          <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} />

          <Input label="Purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)} />

          <Input
            label="Destination"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              type="date"
              label="Start date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            <Input
              type="date"
              label="End date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>

          <AllowanceFields country={workspace?.country || ''} value={allowances} onChange={setAllowances} disabled={saving}/>
          {allowances.eligible_business_trip&&<div className="grid gap-3 sm:grid-cols-2"><Select label="Allowance expense account" value={allowanceAccount} onChange={e=>setAllowanceAccount(e.target.value)}><option value="">Choose account</option>{accounts.filter(a=>a.is_active&&a.type==='expense').map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</Select><Select label="VAT classification (no input VAT claim)" value={allowanceVat} onChange={e=>setAllowanceVat(e.target.value)}><option value="">Choose classification</option>{vatCodes.filter(v=>Number(v.vat_rate)===0&&v.applies_to!=='sales').map(v=><option key={v.id} value={v.id}>{v.code} · {v.name}</option>)}</Select></div>}
          <div className="text-xs text-gray-500">
            The trip starts <span className="font-medium">OPEN</span>. Edit receipts until you choose Close trip to lock the summary and post its expenses.
          </div>

          {errorMsg && (
            <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-3">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="p-5 sm:p-6 border-t flex flex-col sm:flex-row sm:justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={saving}>
            {saving ? 'Creating…' : 'Create Trip'}
          </Button>
        </div>
      </div>
    </div>
  );
}