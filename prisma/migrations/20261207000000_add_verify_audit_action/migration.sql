-- Step 13.2: dedicated audit action for user-requested invoice document
-- verification. Local migration only — not deployed yet.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'VERIFY';
