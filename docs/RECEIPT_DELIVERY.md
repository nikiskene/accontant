# Receipt delivery and automatic checking

EU aliases eu@iacy.com and iacyeu@iacy.com map to the Austrian company; fzco@iacy.com maps to FZCO. All three Microsoft addresses resolve to billing@iacy.com's mailbox. An app alias mapping does not prove SMTP delivery.

Read-only diagnosis on 28 December 2026 confirmed sent copies of January receipts addressed to eu@iacy.com in the connected Gmail account. None were present in the receiving Microsoft mailbox or Samly's receipt-email table at diagnosis time; the latest mailbox item was dated 23 December. The Microsoft Inbox was empty. Existing stored receipts remained available in Samly even where source messages had subsequently been deleted. This finding requires Microsoft mail-flow/message-trace review for the sender stolz2000@gmail.com and recipient eu@iacy.com; do not claim that polling alone resolves upstream delivery.

The inbox now shows last successful sync, latest received source email and a manual Check now action. The ingestion handler accepts its existing private job key, a project-admin credential validated by Auth, or the database-generated scheduled-job key. Ordinary user calls still require authenticated mailbox-review permission. The Edge gateway JWT check is disabled because private scheduled calls authenticate inside the handler; both handlers' modes are recorded in supabase/config.toml to avoid accidental re-enabling during deployment.

Run `supabase/manual/110_schedule_receipt_sync.sql` once. It creates a private database-generated key, validates it only through the service role, and installs a five-minute pg_cron/pg_net intake job. No secret is hardcoded in the migration or exposed to browser users. The SQL installation itself does not send emails. It initiates normal intake checks on the schedule, preserving duplicate/deletion suppression and company routing.

The protected diagnose action reads mailbox metadata and rules for authorized review; alias probes and any provider-admin metadata are restricted to project service credentials. It does not mark, move, forward or delete messages. No user message was sent during diagnosis.
