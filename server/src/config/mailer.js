import nodemailer from 'nodemailer';
import { env, isProd } from './env.js';

let transportPromise;

async function createTransport() {
  // Automated tests: build the message but send nothing (no network).
  if (env.NODE_ENV === 'test') return nodemailer.createTransport({ jsonTransport: true });
  if (env.SMTP_HOST) {
    return nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465, // port 465 is TLS from the start
      // Other ports must upgrade with STARTTLS. Without this a network attacker could strip the upgrade
      // and read the link in plain text. Certificates are always verified (nodemailer's default).
      requireTLS: isProd && env.SMTP_PORT !== 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  // Development: a throwaway Ethereal inbox. Nothing is delivered to real people.
  const account = await nodemailer.createTestAccount();
  return nodemailer.createTransport({
    host: account.smtp.host,
    port: account.smtp.port,
    secure: account.smtp.secure,
    auth: { user: account.user, pass: account.pass },
  });
}

export function getTransport() {
  transportPromise ??= createTransport().catch((err) => {
    transportPromise = undefined; // try again next time
    throw err;
  });
  return transportPromise;
}

export const usingTestInbox = !env.SMTP_HOST && env.NODE_ENV !== 'test';
