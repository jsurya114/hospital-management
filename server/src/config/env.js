import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  // Number of reverse proxies in front of the API. 0 = none (client IP is the socket address).
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  CLIENT_ORIGIN: z.string().url().refine((v) => !v.endsWith('/'), 'no trailing slash'),
  // Signs access tokens. Generate with: openssl rand -base64 48
  JWT_ACCESS_SECRET: z.string().min(32, 'min 32 characters'),
  // The refresh cookie is always Secure in production. Chrome accepts Secure cookies on http://localhost;
  // set false in development only if your browser (e.g. Safari) rejects them.
  COOKIE_SECURE: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  // Key for hashing emailed login codes (HMAC). Generate with: openssl rand -base64 32
  OTP_HMAC_KEY: z.string().min(32, 'min 32 characters'),
  // Key for the audit log hash chain. Whoever has only the database cannot forge entries without it.
  AUDIT_HMAC_KEY: z.string().min(32, 'min 32 characters'),
  // TESTING ONLY. When true, the login code is also returned in the API response (as demoOtp).
  // The server refuses to start with this on in production.
  OTP_DEMO_MODE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  DATABASE_URL: z
    .string()
    .url()
    .refine((v) => /^postgres(ql)?:\/\//.test(v), 'must be a postgresql:// URL'),

  // Email. In development, leave SMTP_HOST empty: a free Ethereal test inbox is used and no real email is sent.
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
  MAIL_FROM: z.string().min(3).default('Hospital Platform <no-reply@hospital.example>'),

  // Used only by `npm run db:seed`. Optional here so the API can run without them.
  SEED_ADMIN_EMAIL: z.string().email().optional(),
  SEED_ADMIN_NAME: z.string().min(1).max(100).optional(),
  SEED_ADMIN_PASSWORD: z.string().min(12, 'min 12 characters').max(128).optional(),
});

const parsed = schema
  .refine((e) => e.NODE_ENV !== 'production' || e.SMTP_HOST, {
    path: ['SMTP_HOST'],
    message: 'required in production',
  })
  .refine((e) => !(e.NODE_ENV === 'production' && e.OTP_DEMO_MODE), {
    path: ['OTP_DEMO_MODE'],
    message: 'must be false in production',
  })
  .refine((e) => e.NODE_ENV !== 'production' || e.COOKIE_SECURE, {
    path: ['COOKIE_SECURE'],
    message: 'must be true in production',
  })
  // An empty value in .env (for example `SMTP_HOST=`) means "not set".
  .safeParse(Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== '')));
if (!parsed.success) {
  // Print only which variables are wrong, never their values.
  const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
  console.error(`Invalid environment configuration: ${names}`);
  process.exit(1);
}

export const env = Object.freeze(parsed.data);
export const isProd = env.NODE_ENV === 'production';
