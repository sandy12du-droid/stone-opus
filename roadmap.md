# Tasks
- [x] Correct and verify selected-location currency across the requested pages.
- [x] Add company/warehouse location setup with an explicit currency.
- [x] Scope records, summaries, sample screens and creation currencies to the selected location; new locations start empty.
- [x] Verify creation, empty-location views, record read-back and location switch-back.

## Kenya accounting and inventory ERP
- [x] Define Kenya-only architecture, schema, accounting rules and transaction flows from the uploaded brief.
- [x] Build secured company setup, persisted customer/supplier masters and transaction-derived financial overview; verify saved records, zero balances and HQ isolation.
- [x] Kenya sales invoices (KSh), stock receiving/transfers/adjustments with audit trail, invoice + stock posting to ledger, customer payments.
- [x] Purchase orders, warehouse receiving and supplier bills.
- [x] Sales orders.
- [x] Credit notes with reversing entries; P&L, balance sheet and cash flow statements.
- [x] Expenses, customer refunds.
- [x] Invoice PDFs, email/WhatsApp hand-off with recorded status, configurable tax codes, eTIMS test-mode validation.
- [ ] Live email/WhatsApp delivery confirmation and live KRA eTIMS submission (blocked: provider accounts and KRA credentials).
- [x] Approval threshold workflow; CSV exports for invoices, stock and ledger.
- [x] Scoped search and automated accounting/location-isolation tests.
- [x] Kenya AI records assistant with authorized, linked citations through AI Gateway.
- [x] Per-user named search views with reopen, update and delete.
- [x] Dedicated shareable Kenya record detail pages; replace search pop-up links.

## Current request
- [ ] Connect live KRA eTIMS submission securely; blocked until approved OSCU/VSCU credentials and production access are supplied.
- [ ] Fix the remaining stone_products anonymous-read security finding and re-scan; leave all other findings unchanged unless newly reported.
- [ ] Require owner approval for every Kenya invoice and expense before posting, with a dedicated pending-approval page.
- [ ] Complete supplier POs with auditable delivery receipts, bill matching and balanced ledger postings.
- [ ] Add Kenya bank statements, reconciliation, balances and links to invoices, expenses and payments.
- [ ] Add focused accounting, approval, reconciliation and location-isolation tests; verify the main flows in the preview.

Invoices post through the stock-aware posting function; period locks are still pending. Live email, WhatsApp Business and KRA eTIMS require provider configuration.