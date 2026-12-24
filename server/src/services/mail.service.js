import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { getTransport, usingTestInbox } from '../config/mailer.js';

export async function sendRegistrationEmail(to, link) {
  const transport = await getTransport();
  const info = await transport.sendMail({
    from: env.MAIL_FROM,
    to,
    subject: 'Complete your hospital registration',
    text:
      'Use this link to finish your registration. It works once and expires in 30 minutes.\n\n' +
      `${link}\n\n` +
      'If you did not ask for this, you can ignore this email.',
  });
  // Development only: where to read the test email. The email address is not printed.
  if (usingTestInbox) console.log(`Test email sent. Preview: ${nodemailer.getTestMessageUrl(info)}`);
}
