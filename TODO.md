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
- [ ] Warehouse-scoped stock views/reports.

## Explicitly out of scope

Phase 2 features are not started:

- AI/forecasting/OCR.
- Import/export and advanced reporting.
- Payment gateway or accounting integrations.
- Multi-company membership.
- Supabase deployment, RLS, or database auditing.
