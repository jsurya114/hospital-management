-- MFA is now required. Every session that exists was created before it was enforced, so end them all once.
-- (Going forward, enabling MFA revokes the user's older sessions in code.)
UPDATE "Session" SET "revokedAt" = now() AT TIME ZONE 'utc' WHERE "revokedAt" IS NULL;
