# Supplier defaults and uninterrupted expense capture

Run `docs/SUPPLIER_EXPENSE_DEFAULTS.sql` once in Samly's Supabase SQL Editor. The verification returns `supplier_expense_defaults: true` and `company_validation: true`. No existing supplier, receipt, transaction or tax treatment is rewritten.

Supplier cards now offer optional purchase VAT code, expense account, private-share percentage (including an explicit 0%), and payment/clearing account. Purchase defaults are stored separately from customer sales VAT choices. Each default belongs to the supplier's local company; database validation rejects cross-company, inactive or unsuitable accounts and non-purchase VAT codes. Existing RLS permissions still govern supplier edits. Shared-customer identity syncing does not copy accounting defaults to another company.

New Expense and receipt-inbox selection apply configured supplier defaults once. Every value remains editable. Blank defaults leave existing choices unchanged; existing split expense accounts and VAT codes are preserved, with supplier defaults filling empty choices. Austrian private share uses the receipt-wide mechanism; other companies use line shares. VAT amounts are recomputed from gross only when the supplier VAT classification is applied. Explicit supplier defaults take precedence over recurring prefill.

Both expense screens open the full supplier form in place through New supplier. Saving persists identity, contact details and defaults together, selects the saved supplier and closes the dialog. The receipt form remains mounted, including amounts, dedication, splits, date and current choices. Supplier-list refresh is local: it does not call the app-wide reference-data refresh, which previously unmounted the expense form and lost the in-progress entry. The dialog does not close on a backdrop click. Saving a supplier does not post the expense; Create expense or Approve and book remains explicit.

An already-existing supplier is offered for explicit reuse; defaults entered for a new supplier are not silently written over the existing record. Customer-only identities require explicit Vendor activation on their card.

The frontend detects whether the SQL columns are installed. Until then, supplier defaults are disabled with a setup message, while ordinary supplier capture remains available. Reopen the supplier after installing the SQL.

Validation: source syntax reviewed; no local tests, builds, screen activity, or SQL execution. Database installation, financial flow checks and device QA remain owner-run.
