# NIAGARA ERP — LOCAL development launcher (isolated database).
#
# Runs the Next.js app against the dedicated LOCAL PostgreSQL container
# defined in docker-compose.dev.yml (127.0.0.1:55432, db `niagara_dev`).
#
# !! This OVERRIDES DATABASE_URL/DIRECT_URL for this process only.
# !! The hosted Supabase database in `.env` is NOT touched.
# !! To use the hosted DB instead, just run:  npm run dev
#
# Usage (from repo root, PowerShell):
#   .\scripts\dev-local.ps1
#
# First-time / reset local DB:
#   docker compose -f docker-compose.dev.yml up -d
#   $env:DATABASE_URL="postgresql://niagara:niagara_dev@127.0.0.1:55432/niagara_dev"
#   $env:DIRECT_URL=$env:DATABASE_URL
#   npx prisma migrate deploy
#   npx tsx prisma/seed.ts

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $repoRoot

$localUrl = "postgresql://niagara:niagara_dev@127.0.0.1:55432/niagara_dev"

Write-Host "==> Ensuring local database container is running..." -ForegroundColor Cyan
 docker compose -f docker-compose.dev.yml up -d | Out-Null

Write-Host "==> Target database: LOCAL niagara_dev @ 127.0.0.1:55432" -ForegroundColor Green
Write-Host "    (hosted Supabase DB in .env is bypassed for this process)" -ForegroundColor DarkGray

$env:DATABASE_URL = $localUrl
$env:DIRECT_URL  = $localUrl

npm run dev
