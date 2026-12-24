// Shared by password login and MFA code checks: 5 failures in 15 minutes lock the email.
export const MAX_FAILURES = 5;
export const LOCK_WINDOW_MS = 15 * 60 * 1000;
