// src/components/trips/TripReceiptForm.tsx
import { Button } from '../Button';
import { Input } from '../Input';
import type {Account,VatCode} from '../../lib/types';
import { Select } from '../Select';

const CURRENCIES = ['AED', 'EUR', 'USD', 'HKD', 'CNY', 'CHF', 'GBP'] as const;
export type Currency = (typeof CURRENCIES)[number];

export function TripReceiptForm(props: {
  accounts:Account[]; codes:VatCode[]; accountId:string; vatCodeId:string;
  onAccountChange:(id:string)=>void; onVatCodeChange:(id:string)=>void; reportingCurrency:string;
  editing?:boolean; dirty?:boolean; onCancelEdit?:()=>void;
  locked: boolean;
  date: string;
  merchant: string;
  amount: string;
  currency: Currency;
  desc: string;
  onChange: (patch: Partial<{ date: string; merchant: string; amount: string; currency: Currency; desc: string }>) => void;
  onAdd: () => void;
  saving: boolean;
  category?:string;
  onCategoryChange?:(value:string)=>void;
}) {
  const { editing,dirty,onCancelEdit,accounts,codes,accountId,vatCodeId,onAccountChange,onVatCodeChange,reportingCurrency,locked, date, merchant, amount, currency, desc, onChange, onAdd, saving, category, onCategoryChange } = props;

  return (
    <div className="bg-gray-50 rounded-lg p-4">
      <div className="text-sm font-semibold text-gray-900 mb-3">{editing?'Edit receipt':'Add receipt'}</div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="lg:col-span-2">
          <Input
            type="date"
            label="Date"
            value={date}
            onChange={(e) => onChange({ date: e.target.value })}
            disabled={locked}
          />
        </div>

        <div className="lg:col-span-2">
          <Input
            label="Partner"
            value={merchant}
            onChange={(e) => onChange({ merchant: e.target.value })}
            disabled={locked}
          />
        </div>

        <div className="lg:col-span-1">
          <Input
            label="Amount"
            value={amount}
            onChange={(e) => onChange({ amount: e.target.value })}
            disabled={locked}
          />
        </div>

        <div className="lg:col-span-1">
          <Select
            label="Currency"
            value={currency}
            onChange={(e) => onChange({ currency: e.target.value as Currency })}
            disabled={locked}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </div>

        <div className="sm:col-span-2 lg:col-span-6">
          <Input
            label="Description"
            value={desc}
            onChange={(e) => onChange({ desc: e.target.value })}
            disabled={locked}
          />
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3 mt-3"><Select label="Expense account" value={accountId} disabled={locked} onChange={e=>onAccountChange(e.target.value)}><option value="">Choose account</option>{accounts.filter(a=>['expense','cogs','asset'].includes(a.type)).map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</Select><Select label="VAT classification" value={vatCodeId} disabled={locked} onChange={e=>onVatCodeChange(e.target.value)}><option value="">Choose classification</option>{codes.filter(code=>code.applies_to!=='sales').map(code=><option key={code.id} value={code.id}>{code.code} · {code.name}</option>)}</Select></div>
      {onCategoryChange&&<Select label="Expense category" value={category || 'other'} disabled={locked} onChange={e=>onCategoryChange(e.target.value)}><option value="other">Other business costs</option><option value="accommodation">Hotel / accommodation</option><option value="meals">Meals</option><option value="incidentals">Incidentals</option></Select>}
      <div className="mt-3 flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
        <div className="text-xs text-gray-600">
          Converted to {reportingCurrency} using the expense-date exchange rate. For private shares or restricted VAT, book through the receipt inbox and select this trip.
        </div>

        {dirty&&<Button variant="secondary" disabled={saving} onClick={onCancelEdit}>{editing?'Cancel edit':'Discard unsaved receipt'}</Button>}
        <Button onClick={onAdd} disabled={locked || saving}>
          {saving?'Saving…':editing?'Save changes':'Add receipt'}
        </Button>
      </div>
    </div>
  );
}