-- Feature 20.1: Company -> Branch -> Warehouse foundation.
-- Additive only: new enum, two new tables, new nullable columns, backfill of
-- a default "PUSAT" branch per company, then tenant-safe composite FKs and
-- Warehouse.branch_id NOT NULL. All DDL is guarded so the migration can be
-- safely retried. No historical business data is modified.

-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BranchStatus') THEN
    CREATE TYPE "BranchStatus" AS ENUM ('ACTIVE', 'INACTIVE');
  END IF;
END $$;

-- CreateTable: organizational branch (operational location, not a legal entity).
CREATE TABLE IF NOT EXISTS "branches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "BranchStatus" NOT NULL DEFAULT 'ACTIVE',
    "address" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Jakarta',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable: user-to-branch membership (OWNER is implicit, others explicit).
CREATE TABLE IF NOT EXISTS "user_branch_accesses" (
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_branch_accesses_pkey" PRIMARY KEY ("company_id", "user_id", "branch_id")
);

-- New columns (nullable until backfill completes).
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "default_branch_id" UUID;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_branch_id" UUID;
ALTER TABLE "warehouses" ADD COLUMN IF NOT EXISTS "branch_id" UUID;

-- Unique targets required by tenant-safe composite relations.
CREATE UNIQUE INDEX IF NOT EXISTS "branches_company_id_id_key"
  ON "branches" ("company_id", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "branches_company_id_code_key"
  ON "branches" ("company_id", "code");
CREATE UNIQUE INDEX IF NOT EXISTS "users_company_id_id_key"
  ON "users" ("company_id", "id");
CREATE UNIQUE INDEX IF NOT EXISTS "companies_id_default_branch_id_key"
  ON "companies" ("id", "default_branch_id");
CREATE INDEX IF NOT EXISTS "branches_company_id_status_idx"
  ON "branches" ("company_id", "status");
CREATE INDEX IF NOT EXISTS "user_branch_accesses_company_id_branch_id_idx"
  ON "user_branch_accesses" ("company_id", "branch_id");
CREATE INDEX IF NOT EXISTS "warehouses_company_id_branch_id_idx"
  ON "warehouses" ("company_id", "branch_id");

-- Backfill: one default PUSAT branch per company, default pointers, explicit
-- membership for every non-OWNER user, and warehouse ownership.
DO $$
DECLARE
  comp RECORD;
  v_branch_id UUID;
BEGIN
  FOR comp IN SELECT id, timezone FROM companies LOOP
    -- Reuse an existing PUSAT branch only when its metadata matches the
    -- intended default; conflicting metadata fails loudly instead of being
    -- silently overwritten.
    SELECT b.id INTO v_branch_id
      FROM branches b
     WHERE b.company_id = comp.id AND b.code = 'PUSAT';
    IF v_branch_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM branches b
         WHERE b.id = v_branch_id
           AND b.name = 'Kantor Pusat'
           AND b.status = 'ACTIVE'
      ) THEN
        RAISE EXCEPTION 'Branch PUSAT for company % has conflicting metadata', comp.id;
      END IF;
    ELSE
      INSERT INTO branches (company_id, code, name, status, timezone)
      VALUES (comp.id, 'PUSAT', 'Kantor Pusat', 'ACTIVE', comp.timezone)
      RETURNING id INTO v_branch_id;
    END IF;

    UPDATE companies SET default_branch_id = v_branch_id WHERE id = comp.id;
    UPDATE users SET default_branch_id = v_branch_id
     WHERE company_id = comp.id AND default_branch_id IS NULL;
    INSERT INTO user_branch_accesses (company_id, user_id, branch_id)
    SELECT u.company_id, u.id, v_branch_id
      FROM users u
     WHERE u.company_id = comp.id
       AND u.role::text <> 'OWNER'
       AND u.default_branch_id = v_branch_id
    ON CONFLICT DO NOTHING;
    UPDATE warehouses SET branch_id = v_branch_id
     WHERE company_id = comp.id AND branch_id IS NULL;
  END LOOP;

  IF EXISTS (SELECT 1 FROM warehouses WHERE branch_id IS NULL) THEN
    RAISE EXCEPTION 'Warehouse branch backfill incomplete: NULL branch_id remains';
  END IF;
END $$;

-- Foreign keys (added after backfill so constraints validate clean data).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'branches_company_id_fkey'
       AND conrelid = 'branches'::regclass
  ) THEN
    ALTER TABLE "branches"
      ADD CONSTRAINT "branches_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'companies_default_branch_id_fkey'
       AND conrelid = 'companies'::regclass
  ) THEN
    ALTER TABLE "companies"
      ADD CONSTRAINT "companies_default_branch_id_fkey"
      FOREIGN KEY ("id", "default_branch_id")
      REFERENCES "branches" ("company_id", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'users_default_branch_id_fkey'
       AND conrelid = 'users'::regclass
  ) THEN
    ALTER TABLE "users"
      ADD CONSTRAINT "users_default_branch_id_fkey"
      FOREIGN KEY ("company_id", "default_branch_id")
      REFERENCES "branches" ("company_id", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'warehouses_branch_id_fkey'
       AND conrelid = 'warehouses'::regclass
  ) THEN
    ALTER TABLE "warehouses"
      ADD CONSTRAINT "warehouses_branch_id_fkey"
      FOREIGN KEY ("company_id", "branch_id")
      REFERENCES "branches" ("company_id", "id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'user_branch_accesses_company_id_fkey'
       AND conrelid = 'user_branch_accesses'::regclass
  ) THEN
    ALTER TABLE "user_branch_accesses"
      ADD CONSTRAINT "user_branch_accesses_company_id_fkey"
      FOREIGN KEY ("company_id") REFERENCES "companies" ("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'user_branch_accesses_user_fkey'
       AND conrelid = 'user_branch_accesses'::regclass
  ) THEN
    ALTER TABLE "user_branch_accesses"
      ADD CONSTRAINT "user_branch_accesses_user_fkey"
      FOREIGN KEY ("company_id", "user_id")
      REFERENCES "users" ("company_id", "id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'user_branch_accesses_branch_fkey'
       AND conrelid = 'user_branch_accesses'::regclass
  ) THEN
    ALTER TABLE "user_branch_accesses"
      ADD CONSTRAINT "user_branch_accesses_branch_fkey"
      FOREIGN KEY ("company_id", "branch_id")
      REFERENCES "branches" ("company_id", "id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Warehouse.branch_id is mandatory after successful backfill.
ALTER TABLE "warehouses" ALTER COLUMN "branch_id" SET NOT NULL;
