// Shared by password login and email-code checks: 5 failures in 15 minutes lock the email.
export const MAX_FAILURES = 5;
export const LOCK_WINDOW_MS = 15 * 60 * 1000;

// Email login codes (OTP)
export const OTP_TTL_MS = 5 * 60 * 1000; // a code works for 5 minutes
export const OTP_MAX_TRIES = 5; // per challenge; a resend does NOT give more tries
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const OTP_MAX_RESENDS = 3; // per challenge
export const OTP_MAX_SENDS_PER_HOUR = 10; // per user, across all logins
