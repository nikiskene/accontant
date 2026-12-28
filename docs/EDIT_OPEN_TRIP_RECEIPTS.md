# Edit receipts until Close trip

Run `supabase/manual/102_edit_open_trip_receipts.sql` in the samly.cc SQL Editor before releasing this frontend. It adds audited source-expense editing with optimistic conflict checks, closes a trip atomically through the existing prepare/file workflow, and protects closed-trip financial fields in both receipt storage paths. Source downloads remain available after closing. Existing rows and ledger postings are not rewritten.

The trip remains Open after creation. Add receipt saves a new source expense immediately. Edit loads the original currency, amount, date, supplier, description, account, VAT classification and category; Save changes updates the expense and retains the old values in audit history. Refreshing the summary and PDF uses the saved values. Calculated allowances continue to be edited through their own controls.

Receipt-inbox items have an Edit receipt link while the trip is Open. Previously booked receipts use the established reversal/replacement correction flow, with a default audit note so a separate explanation is not compulsory for routine open-trip edits. Closed/previously submitted trips have no editable receipt controls, and database guards also reject financial changes or detaching a receipt from a closed trip.

The trip draft is saved when created; there is no need to save the complete trip again after each receipt. Typing in a receipt form is not autosaved. Pending input is labelled, Close trip is unavailable until it is saved or discarded, and the trip's Back action/browser reload warns before discarding it. Receipt inbox retains its existing Save for later action.

Close trip replaces the separate Prepare and Submit buttons. It validates and posts all unposted trip expenses in one transaction, leaves already-booked inbox receipts untouched, and changes the visible state to Closed. A failed close rolls back to the prior state. The summary remains downloadable afterwards. Historical submitted trips remain locked and can be completed using Close trip.

Validation: manual source review and `git diff --check`. No SQL, local builds, tests or browser actions were run, following the owner's standing preference. This change awaits the owner-run SQL and frontend release.

Owner's acceptance steps: create an open trip, add a receipt, edit its amount/description and save, reopen it and compare the PDF. Cancel an edit and verify the saved value remains. Leave an unsaved receipt and confirm Close trip stays unavailable. Edit an inbox-linked receipt while open. Close the trip and verify both source types are locked and the PDF remains accessible.
