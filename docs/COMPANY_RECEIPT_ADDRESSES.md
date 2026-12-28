# Company receipt addresses

Run `supabase/manual/111_company_receipt_addresses.sql` in the SQL Editor. Its final query lists every company and its receipt address. No receipt or historical alias is deleted. Every existing and new company gets its own private Postmark inbox. In Settings, select the company and optionally choose a readable address. Older addresses remain active.

Forward one receipt to each company address and confirm its company, original receipt date, amount and original preview in Receipt inbox. New addresses use `@inbound.samly.cc`. Production mail delivery requires Postmark's inbound domain/webhook to target `postmark-receipt-inbound` with the configured Basic authentication secret. DNS alone does not verify that webhook. A five-minute intake job (migration 110) processes received candidates; originals are queued before extraction. No automatic booking.

Unsupported attachments stay in Lost and found and no longer suppress receipt text in the email. Empty emails also remain visible there. Postmark envelope recipient selects the company; invoice text cannot change ownership. Duplicates are checked within the receiving company. A Microsoft mailbox failure no longer prevents other inboxes from processing.

This change removes hardcoded personal intake aliases and automatic personal invoice BCCs; published legal contact addresses remain. Existing Microsoft inboxes and historical data are retained. SQL execution and end-to-end testing remain owner-run.
