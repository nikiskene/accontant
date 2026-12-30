# Chinese receipts and handwritten reference numbers

Run `supabase/manual/119_receipt_reference_numbers.sql` manually in Samly's SQL
editor before deploying the new scanner. Then run
`supabase/manual/121_monthly_company_receipt_numbers.sql` to activate separate
company/month sequences; its final result should say
`monthly_company_receipt_numbering_ready: true`. The final result should say
`receipt_numbering_ready: true`. Then deploy `scan-receipt`, `ingest-receipts` and
the website. No original supplier invoice numbers or posted transactions are
rewritten by installation.

The shared reader now explicitly handles simplified/traditional Chinese receipt
text, seller versus buyer on fapiao, original invoice number versus invoice code,
Chinese dates, printed totals and CNY/RMB. Supplier names retain their Chinese
characters for exact supplier association; purchase descriptions are requested
in English. Supplier-name normalization and learning signatures preserve Unicode.
A bare yen symbol is insufficient evidence to assume CNY. Foreign printed tax
still needs normal accounting review and does not become domestic input VAT.

In Receipt scanner, choose the company and optionally an open trip, scan the
photo, review the details and submit. The saved screen displays a large reference
such as `EU-2026-01-0001` or `FZCO-2026-01-0001`. Write that on the paper receipt. The trip choice is
explicit and checked against the selected company's open trips; language alone
does not determine the trip, entity or accounting treatment.

References use a database counter per company and receipt month, with concurrency
protection. The receipt date determines the month, not the scan/upload date.
EU and FZCO have separate counters, and each starts at 0001 in each new month:
`EU-2026-01-0001`, `EU-2026-02-0001`, `FZCO-2026-01-0001`.
The first save with a known company and receipt date allocates the reference.
Retries reuse it; discarded photos never allocate one. Deletion does not reuse
numbers. Correcting a date within the same month preserves its number. Moving an
unbooked receipt to another company or month allocates a new reference and records
the previous one in the audit history; write the new number on the paper then.
References already issued before monthly activation remain unchanged, including
numbers already written on paper and posted historical references. No backfill or
ledger rewrite is performed by monthly activation. The original 119 activation
assigned annual references to existing unbooked dated/company-assigned receipts;
121 changes the format for newly assigned references only.

The reference appears in the receipt inbox, new expense ledger invoice-number
field and travel-expense PDF's new Invoice number column. The original supplier
invoice number remains on the receipt and is shown alongside the internal number
in the PDF. Duplicate detection continues using the original supplier number.
The report loads a local SIL-licensed Noto Sans SC font only when Chinese text is
present; no third-party font service receives receipt data.

Font: `public/fonts/NotoSansSC-Regular.ttf`, static weight 400 instantiated from
Noto CJK's `Sans/Variable/TTF/Subset/NotoSansSC-VF.ttf` (notofonts/noto-cjk).
License is included as `public/fonts/NotoSansSC-LICENSE.txt`.

Validation: source syntax and whitespace review only, respecting the owner's
standing no-tests/no-browser/no-SQL workflow. No sample Chinese receipt was
provided, so actual recognition accuracy remains unverified. Owner review: scan
one readable Chinese receipt; check seller, original invoice number/leading
zeros, date and CNY total; choose the China tour; submit and write the displayed
reference; retry once and confirm it is unchanged; book using reviewed FX and VAT
choices; download the trip PDF and confirm the reference and Chinese supplier
name are readable. Compare any duplicate warning against the original receipt.
