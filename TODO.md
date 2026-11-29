# TODO — NIAGARA ERP Phase 1

Last updated: 26 November 2026

## Completed

- [x] Authentication, session handling, logout, and route protection.
- [x] RBAC with `OWNER`, `MANAGER`, `INVENTORY_STAFF`, `CASHIER`, `FINANCE`.
- [x] Dashboard KPIs, sales chart, best sellers, low stock, recent sales.
- [x] Inventory product CRUD, categories, stock adjustments, product detail.
- [x] Global stock movement ledger with search, type filter, and pagination.
- [x] POS catalog, cart, stock validation, atomic checkout, idempotency.
- [x] Sales history, filters, detail, void with stock restoration.
- [x] Financial reports with COGS, gross profit, margins, fiscal periods.
- [x] User management, roles, activation, password reset, owner protection.
- [x] Company settings and fiscal year configuration.
- [x] Personal profile page with self-service password change for every role.
- [x] Unauthorized page and role-aware navigation.
- [x] Prisma schema, initial migration SQL, Supabase schema, and seed script.
- [x] Supabase database configured and schema applied.
- [x] Main seed executed and demo data confirmed.
- [x] Supplementary additive seed executed and verified idempotent.
- [x] Lint, TypeScript, and production build verification.
- [x] COA database foundation: `AccountType` enum, `Account` model, additive
  migration `20261124000000_add_accounts`, and `supabase/schema.sql` update
  (schema only — migration not applied to the database).
- [x] COA backend: `accounts.view`/`accounts.manage` permissions,
  `src/lib/queries/accounts.ts`, `src/lib/actions/accounts.ts` (create,
  update, activate, deactivate) with hierarchy and tenant-isolation rules.
- [x] Vitest test suite (`npm test`) for COA permissions, isolation, and rules.
- [x] COA management UI at `/accounts`: hierarchy tree, filters, account
  create/edit dialogs, activate/deactivate actions.
- [x] Indonesian MSME COA template with preview and idempotent transactional
  apply action (`applyCoaTemplateAction`).
- [x] COA migration `20261124000000_add_accounts` applied to Supabase via
  `prisma migrate deploy`; schema verified up to date.
- [x] Live verification of `/accounts` for all five roles and write-path
  probes (create/duplicate/FK) against Supabase.
- [x] Multi-warehouse database foundation: `Warehouse`, `ProductStock`,
  `StockTransfer`, `StockTransferItem` models, `TransferStatus` enum,
  `TRANSFER_OUT`/`TRANSFER_IN` movement types, nullable warehouse/transfer
  references on sales and stock movements, additive migration
  `20261125000000_add_multi_warehouse` with deterministic backfill to a
  per-company `Gudang Utama` default warehouse (schema only — migration not
  applied to the database).

- [x] Fixed Asset & Depreciation Management (Feature 19): `FixedAsset` +
  `FixedAssetDepreciation` models, `FixedAssetStatus`/`DepreciationMethod`
  enums, five new journal purposes (Aset Tetap, Akumulasi Penyusutan, Beban
  Penyusutan, Laba/Rugi Pelepasan), `fixedassets.view`/`fixedassets.manage`
  permissions, straight-line monthly depreciation engine (final period
  absorbs rounding drift), acquisition/depreciation/disposal journals,
  `/fixed-assets` UI with explorer + dialogs, additive migration
  `20261209000000_add_fixed_assets` (not applied to any database).

- [x] Feature 20.1 — Branch schema foundation: `Branch` +
  `UserBranchAccess` models, `BranchStatus` enum,
  `Company.defaultBranchId`/`User.defaultBranchId`/`Warehouse.branchId`,
  PUSAT default-branch backfill, non-OWNER membership backfill, additive
  guarded migration `20261210000000_add_branches` (not applied). Journal
  source labels for fixed assets added. Branch selector and runtime
  branch authorization deferred to Feature 20.2.

- [x] Feature 20.2 — Branch authorization foundation:
  `src/lib/branch-access.ts` (`allowedBranches`, `getAllowedBranchIds`,
  `requireBranchAccess`, `canReadBranch`/`canWriteBranch`,
  `requireCurrentBranch`, `getBranchScope`), OWNER-implicit /
  non-OWNER-membership rules, inactive-branch read/write policy,
  `src/lib/actions/branches.ts` membership management (assign/remove/
  set-default, OWNER-gated, audited), role-change membership
  synchronization in `updateUserAction`, pre-update role snapshot fix.
  Branch switching UI deferred to Feature 20.9.

- [x] Feature 20.3 — Branch-aware warehouse & stock layer:
  `assertWarehouseBranchAccess` (in-tx warehouse->branch validation),
  `applyStockDelta` actor enforcement covering POS checkout/void,
  purchase receiving, adjustments and opname posting; two-branch transfer
  validation; opname-session and opening-stock write guards; branch-scoped
  reads for warehouses, POS catalog, stock movements, stock card,
  transfers and opname queries; legacy NULL-warehouse movement policy
  documented. Product catalog and dashboard aggregates remain
  company-level.

## Remaining Phase 1 work

### Live application verification

- [ ] Smoke test login for all five roles.
- [ ] Verify unauthorized-route behavior for each role.
- [ ] Verify POS checkout, stock decrement, idempotency, and overselling guard.
- [ ] Verify void flow, stock restoration, and `SALE_VOID` ledger entries.
- [ ] Verify inventory list, product detail, and global movement ledger.
- [ ] Verify financial report totals against SQL validation queries.

> The database is now configured and seeded. These checks require running the
> application against it and have not been started. Do not start Supabase
> deployment, RLS, or database auditing work yet.

### Before production

- [ ] Replace all demo accounts and demo passwords.
- [ ] Generate and store a production `AUTH_SECRET`.
- [ ] Review seed data removal and backup/restore procedure.
- [ ] Confirm server-side authorization on any newly added route or action.
- [ ] Add automated tests for checkout, void, and tenant isolation.

## Multi-warehouse remaining work

- [x] Apply migration `20261125000000_add_multi_warehouse` to Supabase via
  `prisma migrate deploy`; backfill verified live (default warehouse,
  `product_stocks` = `stock_quantity`, sales/movement `warehouse_id`).
- [x] Warehouse CRUD: queries/actions, RBAC permissions (`warehouses.view`/
  `warehouses.manage`), `/warehouses` UI with default-warehouse management.
- [x] Dual-write `ProductStock` + `products.stock_quantity` in checkout,
  void, stock adjustment, and product create paths (`src/lib/stock.ts`
  `applyStockDelta`; default warehouse used until POS picker lands).
- [x] Update seed scripts so new products receive default-warehouse
  `ProductStock` rows (`seed.ts`, `seed-supplemental.ts`).
- [x] POS warehouse selection: selector UI, `?gudang=` param, cart-clear
  confirmation, warehouse-scoped catalog stock, `checkoutAction`
  `warehouseId` validation, warehouse shown on sale detail/list.
- [x] Stock-transfer module: `transfers.view`/`transfers.manage` RBAC,
  `src/lib/queries/transfers.ts` + `src/lib/actions/transfers.ts`
  (draft create, atomic complete, draft-only cancel), `TRF-YYYYMMDD-NNNN`
  numbering, `/inventory/transfers` list + detail UI, multi-row form
  dialog, TRANSFER_OUT/TRANSFER_IN movements; `product.stockQuantity`
  untouched so the stock invariant holds. 114 Vitest, tsc, lint, build
  pass; live queries verified.
- [x] One-time data repair for sale `TRX-20261126-0001` (null
  `warehouse_id`, 4 `product_stocks` mismatches from an unattributed
  checkout — root cause unconfirmed, stale app instance is a hypothesis
  only): Serializable transaction with row locks, guarded updates
  (4/1/4 rows), post-checks passed; invariant restored to 0 mismatches,
  global counts unchanged (219 sales, 610 movements, 47 stocks).
- [x] Customer & supplier management (Step 4A): unified
  `BusinessPartner`/`PartnerType` schema + migration applied to live
  Supabase, `partners.view`/`partners.manage` RBAC,
  `src/lib/queries/partners.ts` + `src/lib/actions/partners.ts`,
  `/partners` "Mitra Usaha" UI with filters/detail/activate-deactivate;
  RBAC smoke test passed for all 5 roles.
- [x] Tiered units / satuan bertingkat (Step 4B): `ProductUnit` model +
  `sale_items.base_quantity`/`conversion_factor_snapshot` +
  `stock_transfer_items` unit snapshot columns, `src/lib/units.ts`
  Decimal conversion helpers, unit-aware checkout/adjust/transfer with
  base-unit balances and historical snapshots, product form unit editor,
  POS unit selector, 174 Vitest + tsc/lint/build green. Migration file
  `20261126000001_add_tiered_units` created, **not yet applied**.
- [x] Purchase management & partial receiving (Step 4C): `Purchase` /
  `PurchaseItem` / `PurchaseReceipt` / `PurchaseReceiptItem` models +
  `PurchaseStatus` enum + `PURCHASE_IN` movement, purchase actions
  (create/edit-draft/submit/cancel/receive) with tiered-unit snapshots
  and last-purchase-cost updates, `/purchases` UI, `purchases.view`/
  `purchases.manage` RBAC, 197 Vitest + tsc/lint/build green. Migration
  `20261127000000_add_purchase_management` created, **not yet applied**.
- [x] Apply migration `20261126000001_add_tiered_units` to Supabase —
  applied & verified.
- [ ] Apply migration `20261127000000_add_purchase_management` to
  Supabase (requires explicit approval).
- [x] Inventory costing methods (Step 5B): `CostingMethod` on companies +
  `activated_at`, FIFO/LAST_COST/WEIGHTED_AVERAGE engine in
  `applyStockDelta`, `/settings` costing config, migration
  `20261128000000_add_inventory_costing` applied & verified
  (LAST_COST remains active).
- [x] Automatic journal entries (Step 5B cont.): sale/void/receipt →
  balanced journal drafts via `account_mappings`, migration
  `20261129000000_add_automatic_journal` applied & verified; 6 approved
  mappings live.
- [x] Audit trail (Step 6): `audit_logs` append-only table +
  `AuditAction` enum + immutability triggers, `writeAuditLog` wired into
  all business actions, `/audit-logs` UI + `audit.view` RBAC, migration
  `20261130000000_add_audit_trail` applied & verified.
- [x] Stock card & stock opname (Step 7): `/inventory/stock-card` ledger
  view with opening/running balances; `/inventory/stock-opname`
  DRAFT→COUNTING→REVIEW→POSTED workflow with per-warehouse advisory-lock
  movement freeze + partial unique index, absolute-quantity posting via
  `setQuantity`, full audit coverage. Migration
  `20261201000000_add_stock_opname` deployed & verified live.
- [x] Expenses & supplier payments (Step 8): `/expenses` DRAFT→POSTED→
  VOIDED/CANCELLED lifecycle with automatic Dr expense / Cr cash-bank
  journals and exact reversals; `/supplier-payments` multi-receipt
  allocation against outstanding AP derived from PURCHASE_RECEIPT
  journals, per-receipt advisory locks, partial payments, void reversal.
  Migration `20261202000000_add_expenses_supplier_payments` created,
  **not yet applied**. 319 Vitest + tsc/lint/build green.
- [x] Commercial invoice PDF foundation (Step 13.1): `sale_invoices` +
  immutable `invoice_document_versions` + monthly `invoice_number_counters`
  (`INV-YYYYMM-####`), pdf-lib A4 renderer with customer/VAT snapshots and
  "bukan Faktur Pajak" disclaimer, private Supabase Storage adapter
  (`x-upsert:false`, content-addressed paths), authenticated
  `/sales/[id]/invoice` download, `sales.invoice` RBAC, POS optional
  customer selection with checkout snapshots. Migration
  `20261206000000_add_sale_invoices` created, **not yet applied**; requires
  private bucket `invoice-documents` + `SUPABASE_URL`/
  `SUPABASE_SERVICE_ROLE_KEY` env before production use. Migration
  `20261206000000_add_sale_invoices` **deployed & verified live** (Step
  13.1D). 480+ Vitest + tsc/lint green.
- [x] Invoice watermark, historical versions & verification (Step 13.2):
  diagonal LUNAS/DIBATALKAN watermark embedded per page from
  `status_snapshot` (generator `invoice-pdf/1.2.0`), historical version
  download via `/sales/[id]/invoice?v=N`, authenticated verification page
  `/sales/[id]/invoice/verify` (VALID/MISMATCH/UNAVAILABLE vs
  `pdf_sha256`/`snapshot_sha256`, hash-verified restore only), `VERIFY`
  audit action via local migration `20261207000000_add_verify_audit_action`
  (**created, not deployed**). 59 targeted Vitest + tsc/lint green.
- [ ] Apply migration `20261202000000_add_expenses_supplier_payments` to
  Supabase (requires explicit approval).
- [x] Off-chain invoice hash registry (Step 13.3A): `document_anchors`
  table + `DocumentAnchorProvider` abstraction, `OFFCHAIN_REGISTRY`
  provider recording verified `pdf_sha256` as `payload_hash` (status
  `CONFIRMED`, `anchor_tx_hash` NULL — explicitly not a blockchain),
  idempotent `registerDocumentAnchor` (verify-VALID gate, unique
  `(company_id, document_version_id)`, P2002 race recovery, conflict
  refusal), registry status UI on sale detail + verify page, `ANCHOR`
  audit action. Local migrations `20261207000000_add_verify_audit_action`
  + `20261208000000_add_document_anchors` created, **not deployed**.
  12 registry + 68 targeted Vitest, tsc/lint/validate green.
- [ ] Apply local migration `20261207000000_add_verify_audit_action` and
  `20261208000000_add_document_anchors` to Supabase before deploying
  Steps 13.2/13.3A (requires explicit approval, in order).
- [ ] Create the private `invoice-documents` storage bucket and set
  `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` (requires explicit approval).
- [ ] Warehouse-scoped stock views/reports.

## Explicitly out of scope

Phase 2 features are not started:

- AI/forecasting/OCR.
- Import/export and advanced reporting.
- Payment gateway or accounting integrations.
- Multi-company membership.
- Supabase deployment, RLS, or database auditing.
