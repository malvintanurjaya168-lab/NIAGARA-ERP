-- Step 11: Indonesian tax automation.
-- Additive only: new columns, new tables, new journal source types, and the
-- global statutory tax_rules registry (reference data, no business records).
--
-- IDEMPOTENT RECOVERY VARIANT (Step 11.6R.2): the first deploy attempt failed
-- on a wrong enum identifier and the second on the tax_rules unique key, so
-- all DDL below is guarded (IF NOT EXISTS / definition-checked DO blocks) to
-- safely continue from the verified partially-applied state. On a clean
-- database every guard simply creates the intended objects.

-- AlterEnum: new journal source types for tax postings.
ALTER TYPE "JournalSourceType" ADD VALUE IF NOT EXISTS 'TAX_ASSESSMENT';
ALTER TYPE "JournalSourceType" ADD VALUE IF NOT EXISTS 'TAX_ASSESSMENT_VOID';
ALTER TYPE "JournalSourceType" ADD VALUE IF NOT EXISTS 'TAX_SETTLEMENT';
ALTER TYPE "JournalSourceType" ADD VALUE IF NOT EXISTS 'PAYROLL';
ALTER TYPE "JournalSourceType" ADD VALUE IF NOT EXISTS 'PAYROLL_VOID';

-- AlterTable: product PPN classification.
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "tax_category" TEXT NOT NULL DEFAULT 'STANDARD';
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "price_includes_vat" BOOLEAN NOT NULL DEFAULT false;

-- CHECK constraint: verify an existing definition before skipping; raise on
-- any incompatible pre-existing constraint rather than silently accepting it.
DO $$
DECLARE
  actual text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO actual
    FROM pg_constraint
   WHERE conname = 'products_tax_category_check'
     AND conrelid = 'products'::regclass;
  IF actual IS NULL THEN
    ALTER TABLE "products" ADD CONSTRAINT "products_tax_category_check"
      CHECK ("tax_category" IN ('STANDARD', 'LUXURY', 'EXEMPT', 'NON_TAXABLE'));
  ELSIF actual IS DISTINCT FROM 'CHECK ((tax_category = ANY (ARRAY[''STANDARD''::text, ''LUXURY''::text, ''EXEMPT''::text, ''NON_TAXABLE''::text])))' THEN
    RAISE EXCEPTION 'products_tax_category_check exists with unexpected definition: %', actual;
  END IF;
END $$;

-- AlterTable: sale-level output VAT total.
ALTER TABLE "sales" ADD COLUMN IF NOT EXISTS "output_vat_total" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable: per-line VAT snapshots (NULL = no VAT on the line).
ALTER TABLE "sale_items" ADD COLUMN IF NOT EXISTS "vat_amount" DECIMAL(18,2);
ALTER TABLE "sale_items" ADD COLUMN IF NOT EXISTS "net_amount" DECIMAL(18,2);
ALTER TABLE "sale_items" ADD COLUMN IF NOT EXISTS "vat_rate" DECIMAL(9,6);
ALTER TABLE "sale_items" ADD COLUMN IF NOT EXISTS "dpp_method" TEXT;

-- AlterTable: business partner PPh 23 profile.
ALTER TABLE "business_partners" ADD COLUMN IF NOT EXISTS "npwp" TEXT;
ALTER TABLE "business_partners" ADD COLUMN IF NOT EXISTS "pph23_exempt" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: purchase receipt input VAT snapshot.
ALTER TABLE "purchase_receipts" ADD COLUMN IF NOT EXISTS "input_vat_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "purchase_receipts" ADD COLUMN IF NOT EXISTS "vat_recoverable" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "purchase_receipts" ADD COLUMN IF NOT EXISTS "tax_invoice_number" TEXT;
ALTER TABLE "purchase_receipts" ADD COLUMN IF NOT EXISTS "tax_invoice_date" DATE;

-- AlterTable: supplier payment PPh 23 withholding snapshot.
ALTER TABLE "supplier_payments" ADD COLUMN IF NOT EXISTS "pph23_object_key" TEXT;
ALTER TABLE "supplier_payments" ADD COLUMN IF NOT EXISTS "pph23_base" DECIMAL(18,2);
ALTER TABLE "supplier_payments" ADD COLUMN IF NOT EXISTS "pph23_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable: expense PPh 23 withholding + optional payee link.
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "partner_id" UUID;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "pph23_object_key" TEXT;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "pph23_base" DECIMAL(18,2);
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "pph23_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateTable: company tax profile (OWNER-confirmed eligibility inputs).
CREATE TABLE IF NOT EXISTS "company_tax_profiles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "legal_form" TEXT,
    "npwp" TEXT,
    "pkp_status" BOOLEAN NOT NULL DEFAULT false,
    "pkp_effective_date" DATE,
    "fiscal_year_note" TEXT,
    "pph_final_regime" TEXT,
    "pph_final_entity_type" TEXT,
    "pph_final_registration_date" DATE,
    "pph_final_external_turnover_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "pph_final_external_turnover_ytd" DECIMAL(18,2),
    "pph_final_spouse_turnover_ytd" DECIMAL(18,2),
    "pph_final_notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "company_tax_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable: global statutory rule registry (effective-dated, versioned).
CREATE TABLE IF NOT EXISTS "tax_rules" (
    "id" UUID NOT NULL,
    "rule_key" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "tax_type" TEXT NOT NULL,
    "object_key" TEXT NOT NULL,
    "rate" DECIMAL(12,8),
    "dpp_method" TEXT,
    "dpp_factor" DECIMAL(12,8),
    "formula" JSONB,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "legal_basis" TEXT NOT NULL,
    "article_ref" TEXT,
    "source_url" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable: OWNER-managed tax account mappings.
CREATE TABLE IF NOT EXISTS "tax_account_mappings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "account_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tax_account_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable: tax assessments (monthly, per tax type; POSTED is unique per
-- company+type+period via the status-scoped unique index below).
CREATE TABLE IF NOT EXISTS "tax_assessments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "tax_type" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "taxable_base" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "details" JSONB,
    "rule_version" TEXT,
    "journal_entry_id" UUID,
    "assessed_by_id" UUID,
    "assessed_at" TIMESTAMPTZ(6),
    "voided_at" TIMESTAMPTZ(6),
    "voided_by_id" UUID,
    "void_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tax_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable: tax settlements (payments to the government).
CREATE TABLE IF NOT EXISTS "tax_settlements" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "tax_type" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "paid_at" DATE NOT NULL,
    "billing_code" TEXT,
    "evidence_ref" TEXT,
    "cash_account_id" UUID NOT NULL,
    "journal_entry_id" UUID,
    "client_request_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable: employee / recipient tax profiles (PPh 21).
CREATE TABLE IF NOT EXISTS "employee_tax_profiles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "npwp" TEXT,
    "identity_number" TEXT,
    "ptkp_status" TEXT NOT NULL,
    "recipient_type" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" DATE,
    "effective_to" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "employee_tax_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable: payroll runs (immutable once POSTED).
CREATE TABLE IF NOT EXISTS "payroll_runs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "total_gross" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_tax" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total_net" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "method" TEXT NOT NULL DEFAULT 'TER_MONTHLY',
    "journal_entry_id" UUID,
    "notes" TEXT,
    "client_request_id" UUID,
    "posted_by_id" UUID,
    "posted_at" TIMESTAMPTZ(6),
    "voided_at" TIMESTAMPTZ(6),
    "voided_by_id" UUID,
    "void_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable: payroll lines (per-employee calculation snapshots).
CREATE TABLE IF NOT EXISTS "payroll_lines" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "payroll_run_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "employee_name" TEXT NOT NULL,
    "gross_amount" DECIMAL(18,2) NOT NULL,
    "taxable_income" DECIMAL(18,2) NOT NULL,
    "pph21_amount" DECIMAL(18,2) NOT NULL,
    "net_amount" DECIMAL(18,2) NOT NULL,
    "ptkp_status" TEXT,
    "pension_contribution" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "ter_category" TEXT,
    "calculation_method" TEXT NOT NULL,
    "rule_version" TEXT,
    "details" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable: PPh 23 (and future withholding) register entries.
CREATE TABLE IF NOT EXISTS "tax_withholdings" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "tax_type" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "partner_id" UUID,
    "object_key" TEXT NOT NULL,
    "base_amount" DECIMAL(18,2) NOT NULL,
    "rate" DECIMAL(12,8) NOT NULL,
    "tax_amount" DECIMAL(18,2) NOT NULL,
    "period" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'POSTED',
    "rule_version" TEXT,
    "journal_entry_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_withholdings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "company_tax_profiles_company_id_key" ON "company_tax_profiles"("company_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "tax_rules_tax_type_object_key_effective_from_idx" ON "tax_rules"("tax_type", "object_key", "effective_from");

-- The obsolete two-column unique could not hold one rule version spanning
-- multiple tax objects (e.g. PPN_OUTPUT covers STANDARD and LUXURY). The
-- resolver keys on (taxType, objectKey, effective dates), so uniqueness is
-- enforced on exactly that identity dimension.
DROP INDEX IF EXISTS "tax_rules_rule_key_version_key";
CREATE UNIQUE INDEX IF NOT EXISTS "tax_rules_tax_type_object_key_version_key" ON "tax_rules"("tax_type", "object_key", "version");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "tax_account_mappings_company_id_purpose_key" ON "tax_account_mappings"("company_id", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "tax_assessments_company_id_tax_type_period_status_key" ON "tax_assessments"("company_id", "tax_type", "period", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "tax_assessments_company_id_tax_type_period_idx" ON "tax_assessments"("company_id", "tax_type", "period");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "tax_settlements_company_id_client_request_id_key" ON "tax_settlements"("company_id", "client_request_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "tax_settlements_company_id_tax_type_period_idx" ON "tax_settlements"("company_id", "tax_type", "period");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "employee_tax_profiles_company_id_id_key" ON "employee_tax_profiles"("company_id", "id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "employee_tax_profiles_company_id_is_active_idx" ON "employee_tax_profiles"("company_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_runs_company_id_id_key" ON "payroll_runs"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_runs_company_id_period_status_key" ON "payroll_runs"("company_id", "period", "status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_runs_company_id_client_request_id_key" ON "payroll_runs"("company_id", "client_request_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "payroll_runs_company_id_period_idx" ON "payroll_runs"("company_id", "period");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_lines_company_id_payroll_run_id_employee_id_key" ON "payroll_lines"("company_id", "payroll_run_id", "employee_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "payroll_lines_company_id_payroll_run_id_idx" ON "payroll_lines"("company_id", "payroll_run_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "tax_withholdings_company_id_source_type_source_id_key" ON "tax_withholdings"("company_id", "source_type", "source_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "tax_withholdings_company_id_tax_type_period_idx" ON "tax_withholdings"("company_id", "tax_type", "period");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "expenses_company_id_partner_id_idx" ON "expenses"("company_id", "partner_id");

-- AddForeignKey: each constraint is created only when absent; an existing
-- constraint whose definition differs from the intended one aborts the
-- migration instead of being silently accepted.
DO $$
DECLARE
  expected record;
  actual text;
BEGIN
  FOR expected IN
    SELECT * FROM (VALUES
      ('expenses', 'expenses_company_id_partner_id_fkey', 'FOREIGN KEY (company_id, partner_id) REFERENCES business_partners(company_id, id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('company_tax_profiles', 'company_tax_profiles_company_id_fkey', 'FOREIGN KEY (company_id) REFERENCES companies(id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('tax_account_mappings', 'tax_account_mappings_company_id_fkey', 'FOREIGN KEY (company_id) REFERENCES companies(id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('tax_account_mappings', 'tax_account_mappings_company_id_account_id_fkey', 'FOREIGN KEY (company_id, account_id) REFERENCES accounts(company_id, id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('tax_assessments', 'tax_assessments_company_id_fkey', 'FOREIGN KEY (company_id) REFERENCES companies(id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('tax_settlements', 'tax_settlements_company_id_fkey', 'FOREIGN KEY (company_id) REFERENCES companies(id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('employee_tax_profiles', 'employee_tax_profiles_company_id_fkey', 'FOREIGN KEY (company_id) REFERENCES companies(id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('payroll_runs', 'payroll_runs_company_id_fkey', 'FOREIGN KEY (company_id) REFERENCES companies(id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('payroll_lines', 'payroll_lines_company_id_fkey', 'FOREIGN KEY (company_id) REFERENCES companies(id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('payroll_lines', 'payroll_lines_company_id_payroll_run_id_fkey', 'FOREIGN KEY (company_id, payroll_run_id) REFERENCES payroll_runs(company_id, id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('payroll_lines', 'payroll_lines_company_id_employee_id_fkey', 'FOREIGN KEY (company_id, employee_id) REFERENCES employee_tax_profiles(company_id, id) ON UPDATE CASCADE ON DELETE RESTRICT'),
      ('tax_withholdings', 'tax_withholdings_company_id_fkey', 'FOREIGN KEY (company_id) REFERENCES companies(id) ON UPDATE CASCADE ON DELETE RESTRICT')
    ) AS v(tbl, con, def)
  LOOP
    SELECT pg_get_constraintdef(oid) INTO actual
      FROM pg_constraint
     WHERE conname = expected.con
       AND conrelid = expected.tbl::regclass;
    IF actual IS NULL THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s', expected.tbl, expected.con, expected.def);
    ELSIF actual IS DISTINCT FROM expected.def THEN
      RAISE EXCEPTION 'Constraint % on % exists with unexpected definition: %', expected.con, expected.tbl, actual;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Statutory tax rule seeds (reference data — NOT business records).
-- Sources: PP 55/2022 jo. PP 20/2026; PMK 131/2024; PMK 11/2025 jo. PMK
-- 53/2025 jo. PMK 1/2026; PP 58/2023 jo. PMK 168/2023; UU HPP (UU 7/2021)
-- Pasal 23. Bracket tables are stored as JSON formulas.
-- ON CONFLICT makes re-runs safe; the verification block below guarantees
-- every expected rule exists with exactly the intended statutory values.
-- ---------------------------------------------------------------------------

-- PPN: pre-2025 flat 11% (UU HPP transition rate).
INSERT INTO "tax_rules" ("id", "rule_key", "version", "tax_type", "object_key", "rate", "dpp_method", "dpp_factor", "effective_from", "effective_to", "legal_basis", "article_ref", "source_url") VALUES
(gen_random_uuid(), 'PPN_OUTPUT', 'UU-HPP-2021-PRE2025', 'PPN', 'STANDARD', 0.11, 'ACTUAL', NULL, '2022-04-01', '2024-12-31', 'UU No. 7 Tahun 2021 (HPP)', 'Pasal 7', 'https://jdih.kemenkeu.go.id'),
(gen_random_uuid(), 'PPN_OUTPUT', 'UU-HPP-2021-PRE2025', 'PPN', 'LUXURY', 0.11, 'ACTUAL', NULL, '2022-04-01', '2024-12-31', 'UU No. 7 Tahun 2021 (HPP)', 'Pasal 7', 'https://jdih.kemenkeu.go.id')
ON CONFLICT ("tax_type", "object_key", "version") DO NOTHING;

-- PPN: from 1 Jan 2025 statutory 12%; ordinary non-luxury supplies use
-- DPP Nilai Lain = 11/12 x DPP (effective 11%), luxury uses full DPP.
INSERT INTO "tax_rules" ("id", "rule_key", "version", "tax_type", "object_key", "rate", "dpp_method", "dpp_factor", "effective_from", "effective_to", "legal_basis", "article_ref", "source_url") VALUES
(gen_random_uuid(), 'PPN_OUTPUT', 'PMK-131-2024', 'PPN', 'STANDARD', 0.12, 'DPP_NILAI_LAIN', 0.9166666666666667, '2025-01-01', NULL, 'PMK No. 131 Tahun 2024 jo. PMK 11/2025 jo. PMK 53/2025 jo. PMK 1/2026', 'Pasal 2', 'https://jdih.kemenkeu.go.id/dok/pmk-131-tahun-2024'),
(gen_random_uuid(), 'PPN_OUTPUT', 'PMK-131-2024', 'PPN', 'LUXURY', 0.12, 'ACTUAL', NULL, '2025-01-01', NULL, 'PMK No. 131 Tahun 2024 jo. PMK 11/2025', 'Pasal 2', 'https://jdih.kemenkeu.go.id/dok/pmk-131-tahun-2024')
ON CONFLICT ("tax_type", "object_key", "version") DO NOTHING;

-- PPh Final UMKM: 0.5% on monthly gross turnover; Rp4.8B annual eligibility
-- threshold; Rp500M/yr exemption for WP OP; entity rules per PP 20/2026.
INSERT INTO "tax_rules" ("id", "rule_key", "version", "tax_type", "object_key", "rate", "formula", "effective_from", "effective_to", "legal_basis", "article_ref", "source_url") VALUES
(gen_random_uuid(), 'PPH_FINAL_UMKM', 'PP-55-2022-PP-20-2026', 'PPH_FINAL', 'MONTHLY_TURNOVER', 0.005,
 '{"annualThreshold": 4800000000, "individualExemptionAnnual": 500000000, "coopMaxYears": 4, "effectiveDate": "2026-04-22", "preAmendmentEffectiveDate": "2022-01-01"}',
 '2022-01-01', NULL, 'PP No. 55 Tahun 2022 jo. PP No. 20 Tahun 2026', 'Pasal 59-62', 'https://jdih.kemenkeu.go.id/dok/pp-20-tahun-2026')
ON CONFLICT ("tax_type", "object_key", "version") DO NOTHING;

-- PPh 21: TER bulanan categories (PMK 168/2023 Lampiran). The selected
-- bracket rate is a FLAT effective rate applied to the whole monthly gross.
INSERT INTO "tax_rules" ("id", "rule_key", "version", "tax_type", "object_key", "formula", "effective_from", "effective_to", "legal_basis", "article_ref", "source_url") VALUES
(gen_random_uuid(), 'PPH21_TER', 'PP-58-2023-PMK-168-2023', 'PPH21', 'TER_A',
 '{"ptkp":["TK0","TK1","K0"],"ptkpAnnual":54000000,"brackets":[[5400000,0],[5650000,0.0025],[5950000,0.005],[6300000,0.0075],[6750000,0.01],[7500000,0.0125],[8550000,0.015],[9650000,0.0175],[10050000,0.02],[10350000,0.0225],[10700000,0.025],[11050000,0.03],[11600000,0.035],[12500000,0.04],[13750000,0.05],[15100000,0.06],[16950000,0.07],[19750000,0.08],[24150000,0.09],[26450000,0.10],[28000000,0.11],[30050000,0.12],[32400000,0.13],[35400000,0.14],[39100000,0.15],[43850000,0.16],[47800000,0.17],[51400000,0.18],[56300000,0.19],[62200000,0.20],[68600000,0.21],[77500000,0.22],[89000000,0.23],[103000000,0.24],[125000000,0.25],[157000000,0.26],[206000000,0.27],[337000000,0.28],[454000000,0.29],[550000000,0.30],[695000000,0.31],[910000000,0.32],[1400000000,0.33],[null,0.34]]}',
 '2024-01-01', NULL, 'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023', 'Lampiran', 'https://pajak.go.id'),
(gen_random_uuid(), 'PPH21_TER', 'PP-58-2023-PMK-168-2023', 'PPH21', 'TER_B',
 '{"ptkp":["TK2","K1","TK3","K2"],"ptkpAnnual":63000000,"brackets":[[6200000,0],[6500000,0.0025],[6850000,0.005],[7300000,0.0075],[9200000,0.01],[10750000,0.015],[11250000,0.02],[11600000,0.025],[12600000,0.03],[13600000,0.04],[14950000,0.05],[16400000,0.06],[18450000,0.07],[21850000,0.08],[26000000,0.09],[27700000,0.10],[29350000,0.11],[31450000,0.12],[33950000,0.13],[37100000,0.14],[41100000,0.15],[45800000,0.16],[49500000,0.17],[53800000,0.18],[58500000,0.19],[64000000,0.20],[71000000,0.21],[80000000,0.22],[93000000,0.23],[109000000,0.24],[129000000,0.25],[163000000,0.26],[211000000,0.27],[374000000,0.28],[459000000,0.29],[555000000,0.30],[704000000,0.31],[957000000,0.32],[1405000000,0.33],[null,0.34]]}',
 '2024-01-01', NULL, 'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023', 'Lampiran', 'https://pajak.go.id'),
(gen_random_uuid(), 'PPH21_TER', 'PP-58-2023-PMK-168-2023', 'PPH21', 'TER_C',
 '{"ptkp":["K3"],"ptkpAnnual":72000000,"brackets":[[6600000,0],[6950000,0.0025],[7350000,0.005],[7800000,0.0075],[8850000,0.01],[9800000,0.0125],[10950000,0.015],[11200000,0.0175],[12050000,0.02],[12950000,0.03],[14150000,0.04],[15550000,0.05],[17050000,0.06],[19500000,0.07],[22700000,0.08],[26600000,0.09],[28100000,0.10],[30100000,0.11],[32600000,0.12],[35400000,0.13],[38900000,0.14],[43000000,0.15],[47400000,0.16],[51200000,0.17],[55800000,0.18],[60400000,0.19],[66700000,0.20],[74500000,0.21],[83200000,0.22],[95600000,0.23],[110000000,0.24],[134000000,0.25],[169000000,0.26],[221000000,0.27],[390000000,0.28],[463000000,0.29],[561000000,0.30],[709000000,0.31],[965000000,0.32],[1419000000,0.33],[null,0.34]]}',
 '2024-01-01', NULL, 'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023', 'Lampiran', 'https://pajak.go.id'),
(gen_random_uuid(), 'PPH21_TER_HARIAN', 'PP-58-2023-PMK-168-2023', 'PPH21', 'TER_HARIAN',
 '{"brackets":[[450000,0],[2500000,0.005],[null,null]],"note":"<=450k: 0%; >450k-2.5jt: 0.5% of gross; >2.5jt: Pasal 17 x 50% of gross"}',
 '2024-01-01', NULL, 'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023', 'Lampiran', 'https://pajak.go.id')
ON CONFLICT ("tax_type", "object_key", "version") DO NOTHING;

INSERT INTO "tax_rules" ("id", "rule_key", "version", "tax_type", "object_key", "formula", "effective_from", "effective_to", "legal_basis", "article_ref", "source_url") VALUES
(gen_random_uuid(), 'PPH21_PASAL17', 'UU-HPP-2021', 'PPH21', 'ANNUAL',
 '{"ptkp":{"TK0":54000000,"TK1":58500000,"TK2":63000000,"TK3":67500000,"K0":58500000,"K1":63000000,"K2":67500000,"K3":72000000},"jabatanRate":0.05,"jabatanMax":6000000,"brackets":[[60000000,0.05],[250000000,0.15],[500000000,0.25],[5000000000,0.30],[null,0.35]]}',
 '2022-01-01', NULL, 'UU No. 7 Tahun 2021 (HPP) jo. PP 58/2023', 'Pasal 17 ayat (1)', 'https://jdih.kemenkeu.go.id')
ON CONFLICT ("tax_type", "object_key", "version") DO NOTHING;

-- PPh 23 (UU HPP): 15% on dividends/interest/royalties/prizes; 2% on
-- qualifying services and non-land/building asset rent. noNpwpMultiplier=2.
INSERT INTO "tax_rules" ("id", "rule_key", "version", "tax_type", "object_key", "rate", "formula", "effective_from", "effective_to", "legal_basis", "article_ref", "source_url") VALUES
(gen_random_uuid(), 'PPH23', 'UU-HPP-2021', 'PPH23', 'DIVIDEND', 0.15, '{"noNpwpMultiplier":2}', '2022-01-01', NULL, 'UU No. 7 Tahun 2021 jo. UU PPh', 'Pasal 23 ayat (1)', 'https://www.pajak.go.id/id/pph-pasal-23'),
(gen_random_uuid(), 'PPH23', 'UU-HPP-2021', 'PPH23', 'INTEREST', 0.15, '{"noNpwpMultiplier":2}', '2022-01-01', NULL, 'UU No. 7 Tahun 2021 jo. UU PPh', 'Pasal 23 ayat (1)', 'https://www.pajak.go.id/id/pph-pasal-23'),
(gen_random_uuid(), 'PPH23', 'UU-HPP-2021', 'PPH23', 'ROYALTY', 0.15, '{"noNpwpMultiplier":2}', '2022-01-01', NULL, 'UU No. 7 Tahun 2021 jo. UU PPh', 'Pasal 23 ayat (1)', 'https://www.pajak.go.id/id/pph-pasal-23'),
(gen_random_uuid(), 'PPH23', 'UU-HPP-2021', 'PPH23', 'PRIZE', 0.15, '{"noNpwpMultiplier":2}', '2022-01-01', NULL, 'UU No. 7 Tahun 2021 jo. UU PPh', 'Pasal 23 ayat (1)', 'https://www.pajak.go.id/id/pph-pasal-23'),
(gen_random_uuid(), 'PPH23', 'UU-HPP-2021', 'PPH23', 'SERVICE_TECHNICAL', 0.02, '{"noNpwpMultiplier":2}', '2022-01-01', NULL, 'UU No. 7 Tahun 2021 jo. UU PPh', 'Pasal 23 ayat (1) huruf c', 'https://www.pajak.go.id/id/pph-pasal-23'),
(gen_random_uuid(), 'PPH23', 'UU-HPP-2021', 'PPH23', 'RENT_ASSET', 0.02, '{"noNpwpMultiplier":2}', '2022-01-01', NULL, 'UU No. 7 Tahun 2021 jo. UU PPh', 'Pasal 23 ayat (1) huruf b', 'https://www.pajak.go.id/id/pph-pasal-23')
ON CONFLICT ("tax_type", "object_key", "version") DO NOTHING;

-- Seed verification: every expected rule must exist under the corrected
-- (tax_type, object_key, version) identity with exactly the intended values.
-- Expected numerics are written at DECIMAL(12,8) precision to mirror storage.
DO $$
DECLARE
  bad int;
BEGIN
  WITH expected(rule_key, version, tax_type, object_key,
                rate, dpp_method, dpp_factor,
                formula, effective_from, effective_to,
                legal_basis, article_ref, source_url) AS (
    VALUES
      ('PPN_OUTPUT','UU-HPP-2021-PRE2025','PPN','STANDARD',0.11,'ACTUAL',NULL,NULL,'2022-04-01','2024-12-31','UU No. 7 Tahun 2021 (HPP)','Pasal 7','https://jdih.kemenkeu.go.id'),
      ('PPN_OUTPUT','UU-HPP-2021-PRE2025','PPN','LUXURY',0.11,'ACTUAL',NULL,NULL,'2022-04-01','2024-12-31','UU No. 7 Tahun 2021 (HPP)','Pasal 7','https://jdih.kemenkeu.go.id'),
      ('PPN_OUTPUT','PMK-131-2024','PPN','STANDARD',0.12,'DPP_NILAI_LAIN',0.91666667,NULL,'2025-01-01',NULL,'PMK No. 131 Tahun 2024 jo. PMK 11/2025 jo. PMK 53/2025 jo. PMK 1/2026','Pasal 2','https://jdih.kemenkeu.go.id/dok/pmk-131-tahun-2024'),
      ('PPN_OUTPUT','PMK-131-2024','PPN','LUXURY',0.12,'ACTUAL',NULL,NULL,'2025-01-01',NULL,'PMK No. 131 Tahun 2024 jo. PMK 11/2025','Pasal 2','https://jdih.kemenkeu.go.id/dok/pmk-131-tahun-2024'),
      ('PPH_FINAL_UMKM','PP-55-2022-PP-20-2026','PPH_FINAL','MONTHLY_TURNOVER',0.005,NULL,NULL,'{"annualThreshold": 4800000000, "individualExemptionAnnual": 500000000, "coopMaxYears": 4, "effectiveDate": "2026-04-22", "preAmendmentEffectiveDate": "2022-01-01"}','2022-01-01',NULL,'PP No. 55 Tahun 2022 jo. PP No. 20 Tahun 2026','Pasal 59-62','https://jdih.kemenkeu.go.id/dok/pp-20-tahun-2026'),
      ('PPH21_TER','PP-58-2023-PMK-168-2023','PPH21','TER_A',NULL,NULL,NULL,'{"ptkp":["TK0","TK1","K0"],"ptkpAnnual":54000000,"brackets":[[5400000,0],[5650000,0.0025],[5950000,0.005],[6300000,0.0075],[6750000,0.01],[7500000,0.0125],[8550000,0.015],[9650000,0.0175],[10050000,0.02],[10350000,0.0225],[10700000,0.025],[11050000,0.03],[11600000,0.035],[12500000,0.04],[13750000,0.05],[15100000,0.06],[16950000,0.07],[19750000,0.08],[24150000,0.09],[26450000,0.10],[28000000,0.11],[30050000,0.12],[32400000,0.13],[35400000,0.14],[39100000,0.15],[43850000,0.16],[47800000,0.17],[51400000,0.18],[56300000,0.19],[62200000,0.20],[68600000,0.21],[77500000,0.22],[89000000,0.23],[103000000,0.24],[125000000,0.25],[157000000,0.26],[206000000,0.27],[337000000,0.28],[454000000,0.29],[550000000,0.30],[695000000,0.31],[910000000,0.32],[1400000000,0.33],[null,0.34]]}','2024-01-01',NULL,'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023','Lampiran','https://pajak.go.id'),
      ('PPH21_TER','PP-58-2023-PMK-168-2023','PPH21','TER_B',NULL,NULL,NULL,'{"ptkp":["TK2","K1","TK3","K2"],"ptkpAnnual":63000000,"brackets":[[6200000,0],[6500000,0.0025],[6850000,0.005],[7300000,0.0075],[9200000,0.01],[10750000,0.015],[11250000,0.02],[11600000,0.025],[12600000,0.03],[13600000,0.04],[14950000,0.05],[16400000,0.06],[18450000,0.07],[21850000,0.08],[26000000,0.09],[27700000,0.10],[29350000,0.11],[31450000,0.12],[33950000,0.13],[37100000,0.14],[41100000,0.15],[45800000,0.16],[49500000,0.17],[53800000,0.18],[58500000,0.19],[64000000,0.20],[71000000,0.21],[80000000,0.22],[93000000,0.23],[109000000,0.24],[129000000,0.25],[163000000,0.26],[211000000,0.27],[374000000,0.28],[459000000,0.29],[555000000,0.30],[704000000,0.31],[957000000,0.32],[1405000000,0.33],[null,0.34]]}','2024-01-01',NULL,'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023','Lampiran','https://pajak.go.id'),
      ('PPH21_TER','PP-58-2023-PMK-168-2023','PPH21','TER_C',NULL,NULL,NULL,'{"ptkp":["K3"],"ptkpAnnual":72000000,"brackets":[[6600000,0],[6950000,0.0025],[7350000,0.005],[7800000,0.0075],[8850000,0.01],[9800000,0.0125],[10950000,0.015],[11200000,0.0175],[12050000,0.02],[12950000,0.03],[14150000,0.04],[15550000,0.05],[17050000,0.06],[19500000,0.07],[22700000,0.08],[26600000,0.09],[28100000,0.10],[30100000,0.11],[32600000,0.12],[35400000,0.13],[38900000,0.14],[43000000,0.15],[47400000,0.16],[51200000,0.17],[55800000,0.18],[60400000,0.19],[66700000,0.20],[74500000,0.21],[83200000,0.22],[95600000,0.23],[110000000,0.24],[134000000,0.25],[169000000,0.26],[221000000,0.27],[390000000,0.28],[463000000,0.29],[561000000,0.30],[709000000,0.31],[965000000,0.32],[1419000000,0.33],[null,0.34]]}','2024-01-01',NULL,'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023','Lampiran','https://pajak.go.id'),
      ('PPH21_TER_HARIAN','PP-58-2023-PMK-168-2023','PPH21','TER_HARIAN',NULL,NULL,NULL,'{"brackets":[[450000,0],[2500000,0.005],[null,null]],"note":"<=450k: 0%; >450k-2.5jt: 0.5% of gross; >2.5jt: Pasal 17 x 50% of gross"}','2024-01-01',NULL,'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023','Lampiran','https://pajak.go.id'),
      ('PPH21_PASAL17','UU-HPP-2021','PPH21','ANNUAL',NULL,NULL,NULL,'{"ptkp":{"TK0":54000000,"TK1":58500000,"TK2":63000000,"TK3":67500000,"K0":58500000,"K1":63000000,"K2":67500000,"K3":72000000},"jabatanRate":0.05,"jabatanMax":6000000,"brackets":[[60000000,0.05],[250000000,0.15],[500000000,0.25],[5000000000,0.30],[null,0.35]]}','2022-01-01',NULL,'UU No. 7 Tahun 2021 (HPP) jo. PP 58/2023','Pasal 17 ayat (1)','https://jdih.kemenkeu.go.id'),
      ('PPH23','UU-HPP-2021','PPH23','DIVIDEND',0.15,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1)','https://www.pajak.go.id/id/pph-pasal-23'),
      ('PPH23','UU-HPP-2021','PPH23','INTEREST',0.15,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1)','https://www.pajak.go.id/id/pph-pasal-23'),
      ('PPH23','UU-HPP-2021','PPH23','ROYALTY',0.15,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1)','https://www.pajak.go.id/id/pph-pasal-23'),
      ('PPH23','UU-HPP-2021','PPH23','PRIZE',0.15,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1)','https://www.pajak.go.id/id/pph-pasal-23'),
      ('PPH23','UU-HPP-2021','PPH23','SERVICE_TECHNICAL',0.02,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1) huruf c','https://www.pajak.go.id/id/pph-pasal-23'),
      ('PPH23','UU-HPP-2021','PPH23','RENT_ASSET',0.02,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1) huruf b','https://www.pajak.go.id/id/pph-pasal-23')
  )
  SELECT count(*) INTO bad
    FROM expected e
    LEFT JOIN "tax_rules" t
      ON t."tax_type" = e.tax_type
     AND t."object_key" = e.object_key
     AND t."version" = e.version
   WHERE t."id" IS NULL
      OR t."rule_key" IS DISTINCT FROM e.rule_key
      OR t."rate" IS DISTINCT FROM e.rate::numeric(12,8)
      OR t."dpp_method" IS DISTINCT FROM e.dpp_method
      OR t."dpp_factor" IS DISTINCT FROM e.dpp_factor::numeric(12,8)
      OR t."formula" IS DISTINCT FROM e.formula::jsonb
      OR t."effective_from" IS DISTINCT FROM e.effective_from::date
      OR t."effective_to" IS DISTINCT FROM e.effective_to::date
      OR t."legal_basis" IS DISTINCT FROM e.legal_basis
      OR t."article_ref" IS DISTINCT FROM e.article_ref
      OR t."source_url" IS DISTINCT FROM e.source_url
      OR t."is_active" IS DISTINCT FROM true;
  IF bad > 0 THEN
    RAISE EXCEPTION 'tax_rules seed verification failed: % expected rule(s) missing or with different statutory values', bad;
  END IF;

  -- Enforce the exact intended seed set: no unexpected tax_rules rows.
  WITH expected(rule_key, version, tax_type, object_key,
                rate, dpp_method, dpp_factor,
                formula, effective_from, effective_to,
                legal_basis, article_ref, source_url) AS (
    VALUES
      ('PPN_OUTPUT','UU-HPP-2021-PRE2025','PPN','STANDARD',0.11,'ACTUAL',NULL,NULL,'2022-04-01','2024-12-31','UU No. 7 Tahun 2021 (HPP)','Pasal 7','https://jdih.kemenkeu.go.id'),
      ('PPN_OUTPUT','UU-HPP-2021-PRE2025','PPN','LUXURY',0.11,'ACTUAL',NULL,NULL,'2022-04-01','2024-12-31','UU No. 7 Tahun 2021 (HPP)','Pasal 7','https://jdih.kemenkeu.go.id'),
      ('PPN_OUTPUT','PMK-131-2024','PPN','STANDARD',0.12,'DPP_NILAI_LAIN',0.91666667,NULL,'2025-01-01',NULL,'PMK No. 131 Tahun 2024 jo. PMK 11/2025 jo. PMK 53/2025 jo. PMK 1/2026','Pasal 2','https://jdih.kemenkeu.go.id/dok/pmk-131-tahun-2024'),
      ('PPN_OUTPUT','PMK-131-2024','PPN','LUXURY',0.12,'ACTUAL',NULL,NULL,'2025-01-01',NULL,'PMK No. 131 Tahun 2024 jo. PMK 11/2025','Pasal 2','https://jdih.kemenkeu.go.id/dok/pmk-131-tahun-2024'),
      ('PPH_FINAL_UMKM','PP-55-2022-PP-20-2026','PPH_FINAL','MONTHLY_TURNOVER',0.005,NULL,NULL,'{"annualThreshold": 4800000000, "individualExemptionAnnual": 500000000, "coopMaxYears": 4, "effectiveDate": "2026-04-22", "preAmendmentEffectiveDate": "2022-01-01"}','2022-01-01',NULL,'PP No. 55 Tahun 2022 jo. PP No. 20 Tahun 2026','Pasal 59-62','https://jdih.kemenkeu.go.id/dok/pp-20-tahun-2026'),
      ('PPH21_TER','PP-58-2023-PMK-168-2023','PPH21','TER_A',NULL,NULL,NULL,'{"ptkp":["TK0","TK1","K0"],"ptkpAnnual":54000000,"brackets":[[5400000,0],[5650000,0.0025],[5950000,0.005],[6300000,0.0075],[6750000,0.01],[7500000,0.0125],[8550000,0.015],[9650000,0.0175],[10050000,0.02],[10350000,0.0225],[10700000,0.025],[11050000,0.03],[11600000,0.035],[12500000,0.04],[13750000,0.05],[15100000,0.06],[16950000,0.07],[19750000,0.08],[24150000,0.09],[26450000,0.10],[28000000,0.11],[30050000,0.12],[32400000,0.13],[35400000,0.14],[39100000,0.15],[43850000,0.16],[47800000,0.17],[51400000,0.18],[56300000,0.19],[62200000,0.20],[68600000,0.21],[77500000,0.22],[89000000,0.23],[103000000,0.24],[125000000,0.25],[157000000,0.26],[206000000,0.27],[337000000,0.28],[454000000,0.29],[550000000,0.30],[695000000,0.31],[910000000,0.32],[1400000000,0.33],[null,0.34]]}','2024-01-01',NULL,'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023','Lampiran','https://pajak.go.id'),
      ('PPH21_TER','PP-58-2023-PMK-168-2023','PPH21','TER_B',NULL,NULL,NULL,'{"ptkp":["TK2","K1","TK3","K2"],"ptkpAnnual":63000000,"brackets":[[6200000,0],[6500000,0.0025],[6850000,0.005],[7300000,0.0075],[9200000,0.01],[10750000,0.015],[11250000,0.02],[11600000,0.025],[12600000,0.03],[13600000,0.04],[14950000,0.05],[16400000,0.06],[18450000,0.07],[21850000,0.08],[26000000,0.09],[27700000,0.10],[29350000,0.11],[31450000,0.12],[33950000,0.13],[37100000,0.14],[41100000,0.15],[45800000,0.16],[49500000,0.17],[53800000,0.18],[58500000,0.19],[64000000,0.20],[71000000,0.21],[80000000,0.22],[93000000,0.23],[109000000,0.24],[129000000,0.25],[163000000,0.26],[211000000,0.27],[374000000,0.28],[459000000,0.29],[555000000,0.30],[704000000,0.31],[957000000,0.32],[1405000000,0.33],[null,0.34]]}','2024-01-01',NULL,'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023','Lampiran','https://pajak.go.id'),
      ('PPH21_TER','PP-58-2023-PMK-168-2023','PPH21','TER_C',NULL,NULL,NULL,'{"ptkp":["K3"],"ptkpAnnual":72000000,"brackets":[[6600000,0],[6950000,0.0025],[7350000,0.005],[7800000,0.0075],[8850000,0.01],[9800000,0.0125],[10950000,0.015],[11200000,0.0175],[12050000,0.02],[12950000,0.03],[14150000,0.04],[15550000,0.05],[17050000,0.06],[19500000,0.07],[22700000,0.08],[26600000,0.09],[28100000,0.10],[30100000,0.11],[32600000,0.12],[35400000,0.13],[38900000,0.14],[43000000,0.15],[47400000,0.16],[51200000,0.17],[55800000,0.18],[60400000,0.19],[66700000,0.20],[74500000,0.21],[83200000,0.22],[95600000,0.23],[110000000,0.24],[134000000,0.25],[169000000,0.26],[221000000,0.27],[390000000,0.28],[463000000,0.29],[561000000,0.30],[709000000,0.31],[965000000,0.32],[1419000000,0.33],[null,0.34]]}','2024-01-01',NULL,'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023','Lampiran','https://pajak.go.id'),
      ('PPH21_TER_HARIAN','PP-58-2023-PMK-168-2023','PPH21','TER_HARIAN',NULL,NULL,NULL,'{"brackets":[[450000,0],[2500000,0.005],[null,null]],"note":"<=450k: 0%; >450k-2.5jt: 0.5% of gross; >2.5jt: Pasal 17 x 50% of gross"}','2024-01-01',NULL,'PP No. 58 Tahun 2023 jo. PMK No. 168 Tahun 2023','Lampiran','https://pajak.go.id'),
      ('PPH21_PASAL17','UU-HPP-2021','PPH21','ANNUAL',NULL,NULL,NULL,'{"ptkp":{"TK0":54000000,"TK1":58500000,"TK2":63000000,"TK3":67500000,"K0":58500000,"K1":63000000,"K2":67500000,"K3":72000000},"jabatanRate":0.05,"jabatanMax":6000000,"brackets":[[60000000,0.05],[250000000,0.15],[500000000,0.25],[5000000000,0.30],[null,0.35]]}','2022-01-01',NULL,'UU No. 7 Tahun 2021 (HPP) jo. PP 58/2023','Pasal 17 ayat (1)','https://jdih.kemenkeu.go.id'),
      ('PPH23','UU-HPP-2021','PPH23','DIVIDEND',0.15,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1)','https://www.pajak.go.id/id/pph-pasal-23'),
      ('PPH23','UU-HPP-2021','PPH23','INTEREST',0.15,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1)','https://www.pajak.go.id/id/pph-pasal-23'),
      ('PPH23','UU-HPP-2021','PPH23','ROYALTY',0.15,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1)','https://www.pajak.go.id/id/pph-pasal-23'),
      ('PPH23','UU-HPP-2021','PPH23','PRIZE',0.15,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1)','https://www.pajak.go.id/id/pph-pasal-23'),
      ('PPH23','UU-HPP-2021','PPH23','SERVICE_TECHNICAL',0.02,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1) huruf c','https://www.pajak.go.id/id/pph-pasal-23'),
      ('PPH23','UU-HPP-2021','PPH23','RENT_ASSET',0.02,NULL,NULL,'{"noNpwpMultiplier":2}','2022-01-01',NULL,'UU No. 7 Tahun 2021 jo. UU PPh','Pasal 23 ayat (1) huruf b','https://www.pajak.go.id/id/pph-pasal-23')
  )
  SELECT count(*) INTO bad
    FROM "tax_rules" t
   WHERE NOT EXISTS (
     SELECT 1 FROM expected e
      WHERE e.tax_type = t."tax_type"
        AND e.object_key = t."object_key"
        AND e.version = t."version");
  IF bad > 0 THEN
    RAISE EXCEPTION 'tax_rules contains % unexpected rule(s) outside the intended seed set', bad;
  END IF;
END $$;
