import type {Account,VatCode,Counterparty} from '../lib/types';
import {SupplierDefaultsFields} from '../features/suppliers/SupplierDefaultsFields';
import {emptySupplierDefaults,supplierDefaults,useSupplierDefaultsReady} from '../features/suppliers/defaults';
import {BuyerFields} from '../features/einvoicing/BuyerFields';
import {endpointDefaults} from '../features/einvoicing/defaults';
import { useEffect, useState, FormEvent } from 'react';
import { useApp } from '../contexts/AppContext';
import { supabase } from '../lib/supabase';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { ArrowLeft } from 'lucide-react';

interface CustomerDetailProps {
  customerId: string;
  embeddedSupplier?: boolean;
  supplierWorkspaceId?: string;
  supplierAccounts?: Account[];
  supplierVatCodes?: VatCode[];
  initialCompanyName?: string;
  onSaved?: (supplier:Counterparty)=>void;
  onCancel?: ()=>void;
  onSavingChange?: (saving:boolean)=>void;
}

function normalizeEmail(email: string): { email: string | null; email_lc: string | null } {
  const e = (email || '').trim();
  if (!e) return { email: null, email_lc: null };
  return { email: e, email_lc: e.toLowerCase() };
}

function parseNumberSafe(v: string): number {
  if (v === null || v === undefined) return 0;
  const s = String(v).trim();
  if (!s) return 0;
  const n = parseFloat(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export function CustomerDetail({ customerId,embeddedSupplier=false,supplierWorkspaceId,supplierAccounts,supplierVatCodes,initialCompanyName='',onSaved,onCancel,onSavingChange }: CustomerDetailProps) {
  const app = useApp();
  const workspaceId=supplierWorkspaceId??app.workspaceId;
  const workspace=app.workspaces.find(item=>item.id===workspaceId);
  const accounts=supplierAccounts??app.accounts,vatCodes=supplierVatCodes??app.vatCodes;
  const defaultsState=useSupplierDefaultsReady(workspaceId);
  const [expenseDefaults,setExpenseDefaults]=useState(emptySupplierDefaults);
  const [duplicateSupplier,setDuplicateSupplier]=useState<Counterparty|null>(null);
  const [einvoiceProfile,setEinvoiceProfile]=useState<Record<string,string>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const isNew = customerId === 'new';
  const requestedRole=embeddedSupplier?'vendor':new URLSearchParams(window.location.search).get('role');
  const returnPage=new URLSearchParams(window.location.search).get('return');

  const [formData, setFormData] = useState({
    alias: '',
    company_name: initialCompanyName,
    street_address: '',
    city: '',
    state: '',
    country: '',
    zip: '',
    phone: '',
    email: '',
    vat_trn: '',
    default_payment_terms: '',
    open_balance: '0',
    is_customer: requestedRole!=='vendor',
    is_vendor: requestedRole==='vendor',
  });

  useEffect(() => {
    if (!isNew && workspaceId) {
      loadCustomer();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, workspaceId]);

  const loadCustomer = async () => {
    try {
      setLoading(true);
      setError('');

      const { data, error } = await supabase
        .from('counterparties')
        .select('*')
        .eq('id', customerId)
        .eq('workspace_id', workspaceId)
        .maybeSingle();

      if (error) throw error;
      if (!data) {
        setError('Customer not found');
        return;
      }

      setEinvoiceProfile(data.einvoice_profile||{});
      setExpenseDefaults(supplierDefaults(data));
      setFormData({
        alias: data.alias || '',
        company_name: data.company_name || '',
        street_address: data.street_address || '',
        city: data.city || '',
        state: data.state || '',
        country: data.country || '',
        zip: data.zip || '',
        phone: data.phone || '',
        email: data.email || '',
        vat_trn: data.vat_trn || '',
        default_payment_terms: data.default_payment_terms || '',
        open_balance: data.open_balance?.toString() || '0',
        is_customer: data.kind === 'customer' || data.kind === 'both',
        is_vendor: data.kind === 'vendor' || data.kind === 'both',
      });
    } catch (err: any) {
      console.error('Error loading customer:', err);
      setError(err.message || 'Failed to load customer');
    } finally {
      setLoading(false);
    }
  };

  const validateEmail = (email: string): boolean => {
    if (!email) return true;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess(false);

    // Company (legal) is required (matches your check constraint)
    if (!formData.company_name.trim()) {
      setError('Company (legal) is required');
      return;
    }
    if(!formData.is_customer&&!formData.is_vendor){setError('Select Customer, Vendor, or both.');return}

    if (formData.email && !validateEmail(formData.email)) {
      setError('Please enter a valid email address');
      return;
    }

    const openBalance = parseNumberSafe(formData.open_balance);
    const { email } = normalizeEmail(formData.email);

    try {
      setSaving(true);onSavingChange?.(true);setDuplicateSupplier(null);

      // IMPORTANT:
      // - Do NOT write `name` (you removed it from DB).
      // - Do NOT write `email_lc` if your DB forbids non-default inserts/updates.
      //   If you have a generated column/trigger for email_lc, only send `email`.
      const customerData: any = {
        workspace_id: workspaceId,
        ...(formData.is_vendor&&defaultsState.ready?expenseDefaults:{}),
        kind: formData.is_customer&&formData.is_vendor?'both':formData.is_vendor?'vendor':'customer',
        alias: formData.alias.trim() || null,
        company_name: formData.company_name.trim(),
        street_address: formData.street_address.trim() || null,
        city: formData.city.trim() || null,
        state: formData.state.trim() || null,
        country: formData.country.trim() || null,
        zip: formData.zip.trim() || null,
        phone: formData.phone.trim() || null,
        email,
        vat_trn: formData.vat_trn.trim() || null,
        einvoice_profile:endpointDefaults(einvoiceProfile,formData.country),
        default_payment_terms: formData.default_payment_terms.trim() || null,
        open_balance: openBalance,
      };

      // If your schema allows setting email_lc, uncomment this block.
      // Otherwise leave it out to avoid: "cannot insert a non-DEFAULT value into column 'email_lc'"
      //
      // customerData.email_lc = email_lc;

      let savedId = customerId;
      if (isNew) {
        // Do not infer an additional role. If the legal entity already exists,
        // open its editor so the user explicitly chooses Customer/Vendor/Both.
        let existingQuery = supabase.from('counterparties').select('*').eq('workspace_id',workspaceId).ilike('company_name',formData.company_name.trim()).limit(1);
        let { data: existing, error: existingError } = await existingQuery.maybeSingle();
        if (existingError) throw existingError;
        if (!existing && email) {
          const emailResult = await supabase.from('counterparties').select('*').eq('workspace_id',workspaceId).ilike('email',email).limit(1).maybeSingle();
          if (emailResult.error) throw emailResult.error;
          existing = emailResult.data;
        }
        if (existing) {
          if(embeddedSupplier){
            if(existing.kind==='vendor'||existing.kind==='both'){setDuplicateSupplier(existing as Counterparty);throw new Error('This supplier already exists. Use the existing supplier below, or adjust the new supplier details.');}
            throw new Error('This company already exists as a customer. Edit its card and enable Vendor before selecting it as a supplier.');
          }
          window.history.pushState({},'',`/customers/${existing.id}?return=${returnPage||'customers'}`);window.dispatchEvent(new PopStateEvent('popstate'));return;
        } else {
          const { data: inserted, error: insertError } = await supabase.from('counterparties').insert(customerData).select('*').single();
          if (insertError) throw insertError;
          savedId = inserted.id;
          if(onSaved){onSaved(inserted as Counterparty);return;}
        }
      } else {
        const { data:updated,error: updateError } = await supabase
          .from('counterparties')
          .update(customerData)
          .eq('id', customerId)
          .eq('workspace_id', workspaceId)
          .select('*').single();

        if (updateError) throw updateError;
        if(onSaved){onSaved(updated as Counterparty);return;}
      }

      setSuccess(true);
      setTimeout(() => {
        const returnTo=sessionStorage.getItem('sales-customer-return');
        if(returnTo){sessionStorage.removeItem('sales-customer-return');sessionStorage.setItem('sales-new-customer-id',savedId);window.history.pushState({},'',returnTo)}
        else window.history.pushState({}, '', returnPage==='suppliers'?'/suppliers':'/customers');
        window.dispatchEvent(new PopStateEvent('popstate'));
      }, 800);
    } catch (err: any) {
      console.error('Error saving customer:', err);
      setError(err.message || 'Failed to save customer');
    } finally {
      setSaving(false);onSavingChange?.(false);
    }
  };

  const handleBack = () => {
    if(onCancel){onCancel();return;}
    window.history.pushState({}, '', returnPage==='suppliers'?'/suppliers':'/customers');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  if (loading) {
    return <div className="text-center py-12">Loading customer...</div>;
  }

  return (
    <div className="max-w-3xl">
      {!embeddedSupplier&&<div className="mb-6">
        <Button variant="ghost" onClick={handleBack} className="mb-4">
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Customers
        </Button>
        <h1 className="text-3xl font-bold text-gray-900">
          {isNew ? 'New Counterparty' : 'Edit Counterparty'}
        </h1>
      </div>}

      <div className={embeddedSupplier?'':'bg-white rounded-lg shadow p-6'}>
        <form onSubmit={handleSubmit} className="space-y-4"><fieldset disabled={saving} className="space-y-4">
          {!embeddedSupplier&&<fieldset className="rounded-lg border border-gray-200 p-4"><legend className="px-1 text-sm font-medium text-gray-700">Show this entry under</legend><div className="flex flex-wrap gap-6"><label className="flex items-center gap-2"><input type="checkbox" checked={formData.is_customer} onChange={e=>setFormData({...formData,is_customer:e.target.checked})}/>Customer</label><label className="flex items-center gap-2"><input type="checkbox" checked={formData.is_vendor} onChange={e=>setFormData({...formData,is_vendor:e.target.checked})}/>Vendor</label></div></fieldset>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Alias"
              value={formData.alias}
              onChange={(e) => setFormData({ ...formData, alias: e.target.value })}
              placeholder="SwipeSwipe"
            />

            <Input
              label="Company (Legal) *"
              value={formData.company_name}
              onChange={(e) => setFormData({ ...formData, company_name: e.target.value })}
              placeholder="SwipeSwipe.co Ltd"
              required
            />
          </div>

          <Input
            label="Street Address"
            value={formData.street_address}
            onChange={(e) => setFormData({ ...formData, street_address: e.target.value })}
            placeholder="123 Main Street"
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="City"
              value={formData.city}
              onChange={(e) => setFormData({ ...formData, city: e.target.value })}
              placeholder="Dubai"
            />

            <Input
              label="State"
              value={formData.state}
              onChange={(e) => setFormData({ ...formData, state: e.target.value })}
              placeholder="Dubai"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Country"
              value={formData.country}
              onChange={(e) => setFormData({ ...formData, country: e.target.value })}
              placeholder="UAE"
            />

            <Input
              label="Zip"
              value={formData.zip}
              onChange={(e) => setFormData({ ...formData, zip: e.target.value })}
              placeholder="12345"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              label="Phone"
              type="tel"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              placeholder="+971 50 123 4567"
            />

            <Input
              label="Email"
              type="email"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="john@example.com"
            />
          </div>

          <Input
            label="Customer UID / VAT ID"
            value={formData.vat_trn}
            onChange={(e) => setFormData({ ...formData, vat_trn: e.target.value })}
            placeholder="For example: ATU12345678"
          />

          {formData.is_customer&&workspace?.country==='AE'&&<details className="border rounded-lg p-4" open={Object.values(einvoiceProfile).some(Boolean)}><summary className="cursor-pointer font-medium">Electronic invoice details (UAE)</summary><div className="space-y-3 mt-3"><p className="text-sm text-gray-600">Save these once for this customer. New invoices use these details; issued invoice snapshots retain their original identity.</p><BuyerFields vatNumber={formData.vat_trn} buyer={endpointDefaults(einvoiceProfile,formData.country)} onChange={value=>setEinvoiceProfile(value as Record<string,string>)}/></div></details>}

          {formData.is_vendor&&<SupplierDefaultsFields value={expenseDefaults} onChange={setExpenseDefaults} accounts={accounts.filter(account=>account.workspace_id===workspaceId)} codes={vatCodes.filter(code=>code.workspace_id===workspaceId)} ready={defaultsState.ready} error={defaultsState.error}/>}

          <Input
            label="Open Balance"
            type="number"
            step="0.01"
            value={formData.open_balance}
            onChange={(e) => setFormData({ ...formData, open_balance: e.target.value })}
            placeholder="0.00"
          />

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">Default payment terms</label>
            <textarea
              rows={3}
              value={formData.default_payment_terms}
              onChange={(e) => setFormData({ ...formData, default_payment_terms: e.target.value })}
              placeholder="For example: 50% on acceptance, 50% within 14 days of invoice"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p className="mt-1 text-xs text-gray-500">Used as the starting text for this customer. It remains editable on every quote or invoice.</p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          {duplicateSupplier&&<Button type="button" variant="secondary" onClick={()=>onSaved?.(duplicateSupplier)}>Use existing supplier · {duplicateSupplier.company_name||duplicateSupplier.name}</Button>}
          {success && (
            <div className="bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg text-sm">
              Counterparty saved successfully! Redirecting...
            </div>
          )}

          <div className="flex flex-wrap gap-3 pt-4">
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : embeddedSupplier?'Save supplier and return to expense':'Save Counterparty'}
            </Button>
            <Button type="button" variant="secondary" onClick={handleBack} disabled={saving}>
              Cancel
            </Button>
          </div>
        </fieldset></form>
      </div>
    </div>
  );
}
