# Invoice customer defaults

Customer country names normalize to ISO two-letter codes. Address schemes have named choices, with the customer's country's common scheme shown first. Full `scheme:address` values split into the two stored fields. Recognizable Austrian VAT, German VAT, US EIN and confirmed UAE TIN addresses fill their schemes when no scheme is selected. Country alone never asserts Peppol registration or chooses a routing fallback.

New UAE invoices and editable invoice preparation reuse the same customer's last issued invoice identity and payment method, with the saved customer profile taking precedence and invoice overrides taking highest precedence. Changing customers clears identity, payment, PO, reference and delivery details before fetching the new customer's defaults; old fetches are ignored. Dates, PO/reference, exchange rate, tax classification, credit reasons and delivery location are not learned. Current customer payment terms continue to prefill new documents.

Customer electronic details are editable on the invoice screen. The explicit **Remember these customer details** action updates the selected customer's existing `einvoice_profile`, scoped to the current workspace, for later invoices. Saving an invoice alone does not silently change the customer master. **Use customer address as delivery location** is an explicit action because the actual delivery location may differ from the billing address.

Preparation shows local and provider-mapping findings together above the fields, removing duplicate messages. A draft can be saved incomplete. Existing database issuance checks and frozen issued snapshots are unchanged. The existing DocFlow mapper still requires provider confirmation for foreign Peppol schemes other than 0235; this update does not claim delivery support for them or enable production sending.

The address refresh button requires `supabase/manual/096_refresh_invoice_customer_address.sql` (equivalent migration: `20261215120000_refresh_invoice_customer_address.sql`). Apply it manually before publishing the frontend. Its final SELECT is a read-only installation check. No provider deployment is required. Local build and automated checks do not establish deployment or authenticated production QA.

Scheme source: https://docs.peppol.eu/poacc/billing/3.0/2025-Q4/codelist/eas/

The invoice detail screen has **Update customer address in invoice**. It copies only `street_address`, `city`, `state`, `zip`, `country` from the linked customer in the same workspace. Names, VAT identity, electronic routing and all invoice lines/amounts/dates remain intact. Permitted issued invoices get a revision with the full original snapshot, an audit event and a resend marker; nothing sends automatically. Identical addresses are a no-op. Drafts can refresh directly. Issued UAE invoices, frozen snapshots, production submissions, void documents and missing original issued identity are blocked on the server.
