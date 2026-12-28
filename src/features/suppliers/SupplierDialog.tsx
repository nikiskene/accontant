import {useState} from 'react';
import {Modal} from '../../components/Modal';
import {CustomerDetail} from '../../pages/CustomerDetail';
import type {Account,VatCode,Counterparty} from '../../lib/types';
export function SupplierDialog({name,onSaved,onClose,workspaceId,accounts,codes}:{workspaceId?:string;accounts?:Account[];codes?:VatCode[];name:string;onSaved:(supplier:Counterparty)=>void;onClose:()=>void}){
 const [saving,setSaving]=useState(false);
 const close=()=>{if(!saving)onClose();};
 return <Modal isOpen title="New supplier" size="xl" closeOnBackdrop={false} onClose={close}><CustomerDetail customerId="new" embeddedSupplier supplierWorkspaceId={workspaceId} supplierAccounts={accounts} supplierVatCodes={codes} initialCompanyName={name} onSaved={onSaved} onCancel={close} onSavingChange={setSaving}/></Modal>;
}
