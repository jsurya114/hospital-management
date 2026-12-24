# Secure Healthcare Administration Platform (Phase 1)

A multi-hospital platform. Phase 1 covers setup and authentication only: staff registration with a verified
email, admin approval, login with mandatory two-step sign-in (TOTP), sessions, and MFA reset.
Patient records, audit log, dashboard, email alerts and AI risk scoring come in later phases.

**Synthetic data only.** Never put real patient or staff data in this system.

Stack: React (Vite) + Node.js/Express + PostgreSQL (Prisma). Plain JavaScript.

```
client/   React app (fetch + plain CSS)
server/   Express API: routes -> controllers -> services -> repositories
          middleware/, validators/, config/, prisma/, scripts/, test/
```

## Setup from a fresh clone

Needs Node 20.6+ (tested on 22), npm, and PostgreSQL running locally.

```bash
git clone https://github.com/jsurya114/hospital-management.git
cd hospital-management

# 1. Server
cd server
npm install                      # also runs `prisma generate`
cp .env.example .env             # then edit .env (see the table below)
createdb hospital_dev            # the database named in DATABASE_URL
npm run db:deploy                # applies the migrations
npm run db:seed                  # creates hospital HSP001, its departments and the first admin
npm run dev                      # API on http://localhost:4000

# 2. Client (second terminal)
cd client
npm install
cp .env.example .env             # optional: only needed if the API is not on localhost:4000
npm run dev                      # app on http://localhost:5173
```

Generate the secrets for `.env`:

```bash
openssl rand -base64 48   # JWT_ACCESS_SECRET
openssl rand -base64 32   # MFA_ENCRYPTION_KEY
```

For development you also need `SEED_ADMIN_PASSWORD` (12+ characters) set before `npm run db:seed`.

Then open http://localhost:5173/login and sign in as the seeded admin. Admins must set up two-step sign-in too:
scan the QR code with an authenticator app, enter one code, and save the recovery codes.

Registration emails: with `SMTP_HOST` empty, a throwaway Ethereal inbox is used and the server console prints a
preview URL (the first email can take about 10 seconds). Nothing real is sent.

### Environment variables (`server/.env`)

| Variable | Meaning |
| --- | --- |
| `NODE_ENV` | `development`, `test` or `production`. Production requires `SMTP_HOST` and `COOKIE_SECURE=true`. |
| `PORT` | API port (default 4000). |
| `TRUST_PROXY` | Number of reverse proxies in front of the API. Default 0. Leave 0 unless really behind that many proxies, otherwise clients can fake their IP for rate limits. |
| `CLIENT_ORIGIN` | The one allowed browser origin (CORS and CSRF check), no trailing slash. |
| `DATABASE_URL` | PostgreSQL connection string. |
| `TEST_DATABASE_URL` | A separate database whose name ends in `_test`. Used only by `npm test`. |
| `JWT_ACCESS_SECRET` | Signs access tokens (32+ characters). |
| `MFA_ENCRYPTION_KEY` | 32 random bytes, base64. Encrypts TOTP secrets. |
| `COOKIE_SECURE` | `true` (default). See Safari note below. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Real email. Leave `SMTP_HOST` empty in development. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SEED_ADMIN_PASSWORD` | Used only by `npm run db:seed`. |

`client/.env`: `VITE_API_URL` (default `http://localhost:4000/api`).

`.env` files are git-ignored. Never commit them.

### Scripts (`server/`)

| Command | Does |
| --- | --- |
| `npm run dev` / `npm start` | Run the API (with / without file watching). |
| `npm run db:migrate -- --name x` | Create and apply a migration in development (also regenerates the client). |
| `npm run db:deploy` | Apply existing migrations (fresh clone, production). |
| `npm run db:seed` | Create the first hospital and admin (safe to run again). |
| `npm test` | Create/migrate the test database and run all tests. |
| `npm run admin:reset-mfa -- <email>` | Reset an admin's MFA from the command line (see below). |

## Tests

```bash
cd server
# TEST_DATABASE_URL in .env must point to a database named *_test
npm test
```

- Uses Node's built-in test runner (`node:test`). No test library was added.
- Uses its own database. `npm test` creates it if missing and applies the migrations. Everything refuses to run
  if the database name does not end in `_test` or equals `DATABASE_URL`, and the wipe step checks
  `current_database()` again. The development database is never touched.
- Emails are never sent in tests (`NODE_ENV=test` builds the message and drops it).
- Per-IP rate limits are real; each test sends its own `X-Forwarded-For` (the test environment sets `TRUST_PROXY=1`).

What is covered (79 tests): registration (link single-use, expiry, hash-only storage, 202 for existing
emails, cooldown race, ADMIN refused, request-only role), approval and hospital isolation (404 for other
hospitals, unverified, already reviewed and unknown ids, parallel approve/reject), login and lockout (generic
errors, 5-in-15 minutes, window expiry, 10 parallel attempts, IP limit), tokens (bad/expired/forged JWTs, role
change applies at once, rotation, reuse of old tokens, parallel refresh, CSRF and origin, logout), MFA (setup,
single-use codes and challenges, recovery codes, parallel codes, wrong-code lockout, encryption, pre-hijacking
fix, expiry) and MFA reset (scope, revocation, record, command-line script).

I broke six rules on purpose (hospital filter, ADMIN protection, token-reuse detection, code single-use, origin
check) and each was caught by a failing test.

## API

Base path `/api`. All responses are JSON and `Cache-Control: no-store`. Errors look like
`{ "error": { "code": "...", "message": "..." } }`. Protected routes need `Authorization: Bearer <access token>`.

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /health` | anyone | API and database status. |
| `POST /auth/register` `{email}` | anyone | Emails a one-time registration link. Always answers 202 (never reveals whether the email has an account). |
| `POST /auth/register/complete` `{token,name,password,hospitalCode,role}` | holder of the link | Creates a PENDING user. `role` is only a request and cannot be ADMIN. |
| `POST /auth/login` `{email,password}` | anyone | Checks the password. Returns only `{mfaToken, mfaStatus}` (`SETUP_REQUIRED` or `CODE_REQUIRED`). No tokens. |
| `POST /auth/mfa/setup/start` `{mfaToken}` | after password | First login: returns the secret, `otpauth` URL and QR code (PNG data URL). |
| `POST /auth/mfa/setup/confirm` `{mfaToken,code}` | after password | Turns MFA on after one valid code. Returns access token, refresh cookie and 10 recovery codes (shown once). |
| `POST /auth/mfa/verify` `{mfaToken,code}` | after password | Later logins: 6-digit code or a recovery code. Returns access token and refresh cookie. |
| `GET /auth/csrf` | anyone | Issues the CSRF token (cookie and body). |
| `POST /auth/refresh` | refresh cookie + CSRF | Rotates the refresh token, returns a new access token. |
| `POST /auth/logout` | refresh cookie + CSRF | Revokes the session. |
| `GET /auth/me` | logged in | Current user. |
| `GET /admin/registrations` | ADMIN | Pending, email-verified registrations of the admin's hospital. |
| `GET /admin/departments` | ADMIN | Departments of the admin's hospital. |
| `POST /admin/registrations/:id/approve` `{role,departmentId}` | ADMIN | Approve; the admin confirms or changes the role (never ADMIN) and picks a department. |
| `POST /admin/registrations/:id/reject` | ADMIN | Reject. |
| `GET /admin/staff` | ADMIN | Approved non-admin staff of the admin's hospital and whether MFA is on. |
| `POST /admin/users/:id/reset-mfa` | ADMIN | Reset MFA of one staff member of the admin's hospital (never an admin). |

React pages: `/register`, `/register/complete`, `/login`, `/home`, `/admin/registrations`, `/admin/staff`.

## Security decisions

- **All checks happen on the server.** The React route guards are only for convenience.
- **Passwords:** argon2id. Login errors are the same for unknown email, wrong password and not-approved
  account; an unknown email is checked against a dummy hash so timing matches. The real reason goes only to
  `LoginAttempt.failureReason`.
- **Lockout:** 5 failures in 15 minutes per email (password and MFA failures together). The attempt is reserved
  before the password is checked, under a database advisory lock, so parallel guesses cannot get around it.
  Plus per-IP rate limits (express-rate-limit).
- **Registration:** the email is verified first. The link is a random 256-bit token, single-use, 30 minutes, only
  its SHA-256 hash is stored, and it sits after `#` in the URL so it never reaches server logs. The response
  does not depend on whether the email exists, and work happens after answering (no timing difference).
  60-second cooldown per email, enforced atomically.
- **Roles:** the role chosen at registration is only a request. The hospital admin confirms or changes it on
  approval and assigns a department of their own hospital. ADMIN can never be requested or assigned; the first
  admin comes from the seed. Role, hospital and status are read from the database on every request.
- **Hospital isolation:** `hospitalId` always comes from the logged-in admin, never from the request. Another
  hospital's user, department or an unknown id all give the same 404.
- **Two-step sign-in (TOTP) for everyone, including admins.** A correct password gives only a 5-minute,
  single-use challenge token (hash stored). No access or refresh token exists until the code is verified.
  TOTP secret: AES-256-GCM with a key from env, random IV, bound to the user id. A secret is shown during
  setup only after being attached to that one login challenge (a secret offered to someone who only knew the
  password is never reused for the real user), and is saved on the user only when a valid code proves it.
  Each code can be used once (last accepted time step is stored). Recovery codes: 10, 16 random characters,
  single-use, stored as hashes, shown once. Enabling MFA ends the user's older sessions.
- **Tokens:** access token is a 15-minute JWT (HS256, issuer and audience checked, required claims) kept in
  memory only. It carries a session id, and every request checks that the session is still valid, so logout,
  rejection and MFA reset take effect immediately. The refresh token is a random value, 7 days, in an
  `HttpOnly; Secure; SameSite=Strict; Path=/api/auth` cookie, rotated on every use. Old tokens are remembered;
  replaying any of them revokes the whole session. Cookie routes also need a CSRF double-submit token and a
  matching `Origin`.
- **MFA reset:** an admin can reset staff of their own hospital only, never an admin (not even themselves). It
  revokes all of that user's sessions, challenges and recovery codes, and is recorded in `MfaReset` (who, when).
  An admin who lost their authenticator is reset with a command on the server:
  `npm run admin:reset-mfa -- admin@example`. That is not an API on purpose: whoever can run it already has the
  server and its database credentials. It is recorded with source `CLI`.
- **Headers and input:** helmet with a strict CSP, single-origin CORS, `x-powered-by` off, JSON body limit,
  zod validation on every body and parameter, generic 500 errors. Passwords and tokens are never logged.
- **No secrets in code.** Configuration is validated at startup; errors name the variable, never its value.

## Known limitations

- **First-login race (accepted, documented):** the first time a user signs in, setup is protected only by their
  password. Someone who learns the password before the real user's first login can enrol their own
  authenticator. An admin who suspects this can reset MFA. A stronger design would require an emailed setup link
  or an admin-triggered enrolment.
- **Lockout by email can be used to annoy a user:** anyone can lock a known email for 15 minutes by failing five
  times. This is the trade-off for protecting accounts from guessing across many IPs. MFA failures share the
  same counter.
- **Two browser tabs and refresh:** refresh tokens rotate. If two tabs refresh at the same instant with the same
  token, one may lose and be logged out (the client shares one refresh per tab, not across tabs).
- **Lost authenticator and recovery codes:** staff need an admin to reset MFA; admins need the command-line reset.
  There is no self-service recovery-code regeneration yet, and no MFA key rotation: losing `MFA_ENCRYPTION_KEY`
  means every user sets up MFA again.
- **Reset race:** a login that finishes its code check in the same millisecond as an admin reset can still create
  one session. It ends on the next reset or logout.
- **Safari and `Secure` cookies on localhost:** Safari may refuse `Secure` cookies on plain `http://localhost`.
  For local development only, set `COOKIE_SECURE=false`. Production refuses to start with `false`.
- **Raw SQL and time zones:** Prisma stores timestamps in UTC, but the database `now()` follows the server time
  zone. In hand-written SQL use `now() AT TIME ZONE 'utc'`.
- **TOTP clock drift:** codes from one 30-second step before or after are accepted.
- **No email when MFA is turned on or reset, and no alert on repeated failures yet** (later phases).
- **Not tested:** real email delivery (SMTP), Firefox/Safari, mobile layout and accessibility audits, natural
  15-minute token expiry in a browser, and load behaviour. The password-correct step is logged as a success in
  `LoginAttempt` before the MFA code is checked.
- The in-memory rate limit counters reset when the server restarts and are per process (a shared store such as
  Redis would be needed for several servers).
