-- Sessions of users without MFA were created before MFA existed (password only). End them.
UPDATE "Session" SET "revokedAt" = now() AT TIME ZONE 'utc'
WHERE "revokedAt" IS NULL AND "userId" IN (SELECT "id" FROM "User" WHERE "mfaEnabledAt" IS NULL);
