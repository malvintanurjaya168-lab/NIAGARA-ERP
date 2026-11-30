-- Add DB-level gen_random_uuid() defaults to legacy `id` columns.
--
-- The original 0_init-era tables were created with `id UUID NOT NULL` and no
-- default, relying on Prisma ORM-level @default(uuid()). Under the Prisma 7
-- Rust-free client + driver adapters the ORM-level uuid() default is not
-- emitted, so inserts fail with a NOT NULL violation on a fresh database.
-- Newer tables already carry DEFAULT gen_random_uuid(); this aligns the
-- remaining tables. Guarded: only columns that are uuid `id` with no default
-- are touched. Fully additive and retry-safe.

DO $$
DECLARE
  target RECORD;
BEGIN
  FOR target IN
    SELECT c.table_name
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema
       AND t.table_name = c.table_name
       AND t.table_type = 'BASE TABLE'
     WHERE c.table_schema = 'public'
       AND c.column_name = 'id'
       AND c.data_type = 'uuid'
       AND c.column_default IS NULL
  LOOP
    EXECUTE format(
      'ALTER TABLE %I ALTER COLUMN id SET DEFAULT gen_random_uuid()',
      target.table_name
    );
  END LOOP;
END $$;
