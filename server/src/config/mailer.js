import nodemailer from 'nodemailer';
import { env } from './env.js';

let transportPromise;

async function createTransport() {
  if (env.SMTP_HOST) {
    return nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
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

export const usingTestInbox = !env.SMTP_HOST;
