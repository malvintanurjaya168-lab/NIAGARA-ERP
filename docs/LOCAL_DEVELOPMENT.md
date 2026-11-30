# Local development database (isolated)

The `.env` `DATABASE_URL`/`DIRECT_URL` point to the **hosted Supabase
database — treat it as PRODUCTION/SHARED and never migrate or seed it from
local work** unless explicitly authorized.

For local development use the dedicated container defined in
`docker-compose.dev.yml`:

- PostgreSQL 17, bound to `127.0.0.1:55432` only.
- Database `niagara_dev`, dedicated volume `niagara-dev-pgdata`.
- Dev-only credentials `niagara` / `niagara_dev` (local only, not secrets).

## Commands

```powershell
# start / stop the local DB
docker compose -f docker-compose.dev.yml up -d
docker compose -f docker-compose.dev.yml down          # keeps data
docker compose -f docker-compose.dev.yml down -v       # deletes local data

# apply migrations + seed (LOCAL ONLY — env vars are overridden per-command)
$env:DATABASE_URL="postgresql://niagara:niagara_dev@127.0.0.1:55432/niagara_dev"
$env:DIRECT_URL=$env:DATABASE_URL
npx prisma migrate deploy
npx tsx prisma/seed.ts

# run the app against the local DB
.\scripts\dev-local.ps1
```

`dev-local.ps1` overrides `DATABASE_URL`/`DIRECT_URL` for its own process
only; `.env` is never modified. Running plain `npm run dev` still uses the
hosted Supabase database from `.env`.

## Migration notes

- `20261209000000_add_fixed_assets`: fixed a statement-ordering defect —
  the `fixed_assets_company_id_id_key` index was created before its table.
  Moved after `CREATE TABLE`; semantics unchanged.
- `20261210000000_add_branches`: renamed the PL/pgSQL variable
  `branch_id` → `v_branch_id` to fix column/variable ambiguity
  (SQLSTATE 42702) on databases containing companies/warehouses.
- `20261211000000_add_uuid_id_defaults` (new): adds
  `DEFAULT gen_random_uuid()` to legacy `id` columns that relied on the
  ORM-level `uuid()` default, which the Prisma 7 Rust-free client does not
  emit. Required for any fresh database.

These migration-file fixes are local uncommitted changes; the same defects
exist in the copies already pushed to GitHub and would fail if deployed
to a fresh or populated database — they should be committed before the
next production migration run.
