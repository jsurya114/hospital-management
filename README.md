# Secure Healthcare Administration Platform (Phase 1)

A multi-hospital platform. Phase 1 covers setup and authentication only: staff registration with a verified
email, admin approval, and login with a one-time code that is emailed after the password (for everyone,
including admins), plus sessions.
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
openssl rand -base64 32   # OTP_HMAC_KEY
openssl rand -base64 32   # AUDIT_HMAC_KEY
```

For development you also need `SEED_ADMIN_PASSWORD` (12+ characters) set before `npm run db:seed`, and
`OTP_DEMO_MODE=true` in `.env` (see below) so you can see the login code.

Then open http://localhost:5173/login and sign in as the seeded admin: enter the password, then the 6-digit code.
With `OTP_DEMO_MODE=true` the code is also shown on the screen in a "Demo mode" box. With it off, the code
arrives only by email.

Emails: with `SMTP_HOST` empty, a throwaway Ethereal inbox is used and nothing real is sent. The server console
prints a preview URL for **registration** emails (the first email can take about 10 seconds). It never prints a
preview URL for **login code** emails, because that link would show the code. So in development use demo mode
to see the code, or configure real SMTP.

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
| `OTP_HMAC_KEY` | Secret key (32+ characters) for hashing emailed login codes. Generate with `openssl rand -base64 32`. |
| `AUDIT_HMAC_KEY` | Secret key (32+ characters) that seals the audit log hash chain. Generate with `openssl rand -base64 32`. Keep it safe: without it the log can no longer be verified. |
| `OTP_DEMO_MODE` | `true` or `false` (default `false`). **Testing only:** when `true` the login code is also returned by the API (`demoOtp`) and shown on screen. The server refuses to start if it is `true` and `NODE_ENV=production`. |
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
- Emails are never sent in tests (`NODE_ENV=test` builds the message and drops it). The test helpers record each
  message, which is how tests read the emailed login code (and can make sending fail on purpose).
- Per-IP rate limits are real; each test sends its own `X-Forwarded-For` (the test environment sets `TRUST_PROXY=1`).

What is covered (106 tests in 6 files):

- `registration.test.js`: link single-use, expiry, hash-only storage, 202 for existing emails, cooldown race,
  ADMIN refused, request-only role.
- `approval.test.js`: approval and hospital isolation (404 for other hospitals, unverified, already reviewed and
  unknown ids), parallel approve/reject.
- `login.test.js`: generic errors, lockout (5 in 15 minutes, window expiry, 10 parallel attempts), IP limit.
- `tokens.test.js`: bad/expired/forged JWTs, role change applies at once, rotation, reuse of old tokens,
  parallel refresh, CSRF and origin, logout.
- `otp.test.js` (demo mode off): no token before the code; 6-digit code emailed; only a keyed hash stored;
  valid 5 minutes; single use; wrong, malformed, expired and unknown codes; 5 tries per challenge (also against
  parallel guesses, and not reset by a resend); resend wait of 60 seconds, 3 resends, old code cancelled, parallel
  resends; a new login cancels the old challenge; parallel correct codes (one winner); wrong codes count towards
  the account lockout; per-IP rate limits on verify (30) and resend (10); the 10-codes-per-hour cap (logins and
  resends, per user, window expiry); email failure; events logged without the code; the code never in the console
  or any response; the old MFA endpoints are gone.
- `otp-demo.test.js`: demo mode on (`demoOtp` in login and resend answers only, same code as the email, rules
  unchanged, mail failure tolerated, code still never logged), and the settings check in fresh processes:
  production with demo mode on refuses to start, production with it off starts, a missing or short
  `OTP_HMAC_KEY` is refused.

I broke the rules on purpose (hospital filter, ADMIN protection, token-reuse detection, origin check, and for the
email code: keyed hash, try limit, resend wait, lockout counting, demo field, hourly cap, single use, the
production demo check, logging the code, the resend IP limit) and each was caught by a failing test. Two of
those (the try limit and the resend wait) are each guarded twice in the code, so a test was sharpened until it
failed when either guard was removed.

## API

Base path `/api`. All responses are JSON and `Cache-Control: no-store`. Errors look like
`{ "error": { "code": "...", "message": "..." } }`. Protected routes need `Authorization: Bearer <access token>`.

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /health` | anyone | API and database status. |
| `POST /auth/register` `{email}` | anyone | Emails a one-time registration link. Always answers 202 (never reveals whether the email has an account). |
| `POST /auth/register/complete` `{token,name,password,hospitalCode,role}` | holder of the link | Creates a PENDING user. `role` is only a request and cannot be ADMIN. |
| `POST /auth/login` `{email,password}` | anyone | Checks the password and emails a 6-digit code. Returns `{challengeToken, maskedEmail, expiresAt, resendAvailableAt, resendsLeft}` and, **only in demo mode**, `demoOtp`. No access or refresh token. |
| `POST /auth/otp/verify` `{challengeToken,code}` | after password | Checks the code. Returns the access token and refresh cookie. Errors: `INVALID_OTP_CODE` (says how many tries are left), `OTP_TOO_MANY_TRIES`, `OTP_EXPIRED`, `ACCOUNT_LOCKED`. |
| `POST /auth/otp/resend` `{challengeToken}` | after password | Emails a new code and cancels the old one. Returns `{expiresAt, resendAvailableAt, resendsLeft}` (and `demoOtp` in demo mode). Errors: `OTP_RESEND_TOO_SOON`, `OTP_RESEND_LIMIT`, `OTP_SEND_LIMIT`, `OTP_EXPIRED`. |
| `GET /auth/csrf` | anyone | Issues the CSRF token (cookie and body). |
| `POST /auth/refresh` | refresh cookie + CSRF | Rotates the refresh token, returns a new access token. |
| `POST /auth/logout` | refresh cookie + CSRF | Revokes the session. |
| `GET /auth/me` | logged in | Current user. |
| `GET /admin/registrations` | ADMIN | Pending, email-verified registrations of the admin's hospital. |
| `GET /admin/departments` | ADMIN | Departments of the admin's hospital. |
| `POST /admin/registrations/:id/approve` `{role,departmentId}` | ADMIN | Approve; the admin confirms or changes the role (never ADMIN) and picks a department. |
| `POST /admin/registrations/:id/reject` | ADMIN | Reject. |
| `GET /admin/staff` | ADMIN | Approved non-admin staff of the admin's hospital. |
| `GET /admin/patients`, `GET /admin/patients/:id` | ADMIN | Patients of the admin's hospital: demographics, department, status and assigned staff. Never clinical data. |
| `POST /admin/patients` `{name,dateOfBirth,sex,phone,departmentId,...}` | ADMIN | Registers a patient in a CLINICAL department of the admin's hospital. The server sets hospital, status and record number (MRN). |
| `GET /admin/patients/:id/assignable-staff` | ADMIN | Doctors and nurses of the patient's department that are not assigned yet. |
| `POST /admin/patients/:id/assignments` `{userId}` | ADMIN | Assigns an approved doctor or nurse of the patient's own department. |
| `DELETE /admin/patients/:id/assignments/:assignmentId` | ADMIN | Ends an assignment (the row is kept). |
| `POST /admin/patients/:id/discharge` | ADMIN | Discharges the patient and ends all active assignments. |
| `GET /patients/purposes` | logged in | The purposes the caller's role may choose. No patient data. |
| `GET /patients`, `GET /patients/:id` (+ `X-Purpose`) | clinical staff | Patients the caller may open, and one record limited to the caller's role. |
| `POST /patients/:id/notes`, `/vitals`, `/prescriptions`, `/lab-orders` | by role | Add clinical entries (see the table above). |
| `GET /admin/audit?limit&beforeSeq&result`, `GET /admin/audit/verify` | ADMIN | The audit log of the admin's hospital (newest first), and a check of its hash chain. Reading either is recorded too. |
| `POST /patients/:id/prescriptions/:rxId/dispense`, `POST /patients/:id/lab-orders/:orderId/results` | pharmacist, lab chemist | Finish open work. |

React pages: `/register`, `/register/complete`, `/login`, `/home`, `/admin/registrations`, `/admin/staff`, `/admin/patients`, `/admin/patients/:id`, `/patients`, `/patients/:id`, `/admin/audit`.

## Security decisions

- **All checks happen on the server.** The React route guards are only for convenience.
- **Passwords:** argon2id. Login errors are the same for unknown email, wrong password and not-approved
  account; an unknown email is checked against a dummy hash so timing matches. The real reason goes only to
  `LoginAttempt.failureReason`.
- **Lockout:** 5 failures in 15 minutes per email (password failures and wrong login codes together). The attempt is reserved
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
- **Email one-time code for everyone, including admins.** A correct password gives only a challenge token (a
  random value, only its hash is stored) and emails a random 6-digit code (`crypto.randomInt`). No access or
  refresh token exists until the code is verified. The code is valid for 5 minutes and works once. Only a hash is
  stored: an HMAC-SHA256 with the secret `OTP_HMAC_KEY` (kept outside the database) over the challenge id and the
  code. A plain hash would be useless here, because there are only a million possible codes. Comparison is
  constant-time. A challenge allows 5 tries in total; a resend does not give more. A resend needs 60 seconds
  since the last code, at most 3 resends are allowed per challenge, and a new code cancels the old one. A new
  password login cancels the older challenge. Each try is reserved in the database before the code is compared,
  and the challenge is used up by a single conditional update, so parallel guesses cannot exceed the limit and
  two parallel correct codes cannot both log in.
- **Codes and lockout:** wrong codes count as failures in the same 5-in-15-minutes lockout as wrong passwords, so
  logging in again does not give unlimited guesses. Sending is limited too: per-IP limits on the verify (30 per
  15 minutes) and resend (10 per 15 minutes) routes, and at most 10 codes per user per hour across logins and
  resends. If the email cannot be sent, the login fails with an error and leaves no challenge behind.
- **The code is never logged.** Not in console output, not in the database (only the hash), not in any API
  response. The `OtpEvent` table records each step (sent, resent, send failed, wrong code, too many tries, expired,
  verified) with user, IP and user agent, but never a code. No test-inbox preview link is printed for code emails.
- **Demo mode (`OTP_DEMO_MODE`):** for testing only. When `true`, the login and resend answers also contain the
  code as `demoOtp`, and the screen shows it under "Demo mode: this code is shown only for testing." Hashing,
  expiry, limits and lockout are unchanged, the email is still sent (a send failure is tolerated in demo mode
  because the code is on screen), and the code is still never logged. The server refuses to start with it on in
  production, and prints a warning at startup whenever it is on. With it off, no response contains the code.
- **Tokens:** access token is a 15-minute JWT (HS256, issuer and audience checked, required claims) kept in
  memory only. It carries a session id, and every request checks that the session is still valid, so logout,
  rejection and account changes take effect immediately. The refresh token is a random value, 7 days, in an
  `HttpOnly; Secure; SameSite=Strict; Path=/api/auth` cookie, rotated on every use. Old tokens are remembered;
  replaying any of them revokes the whole session. Cookie routes also need a CSRF double-submit token and a
  matching `Origin`.
- **Headers and input:** helmet with a strict CSP, single-origin CORS, `x-powered-by` off, JSON body limit,
  zod validation on every body and parameter, generic 500 errors. Passwords and tokens are never logged.
- **No secrets in code.** Configuration is validated at startup; errors name the variable, never its value.

## Patients and assignments (module B, step 1)

- Each department has a `kind`: CLINICAL, PHARMACY, LABORATORY or RECEPTION. A patient belongs to one CLINICAL
  department. The seed creates Cardiology and Neurology (clinical), Pharmacy, Laboratory and Reception.
- Only doctors and nurses are assigned to patients, and only to patients of their own department. Assignments are
  never deleted: ending one (or discharging the patient) sets `endedAt`. The database allows one active assignment
  per patient and staff member (a partial unique index written by hand in the migration), and a discharge locks the
  patient row so an assignment cannot sneak in at the same moment.
- The clinical tables (allergies, vitals, notes, prescriptions, lab orders and results) exist and are filled by the
  seed only. No admin route reads them; the admin API selects demographics, department and assignments.
- `npm run db:seed` also creates four synthetic patients with clinical data. It creates a patient only if its
  record number is free, so running it twice changes nothing.

## Access to patient records (module C)

Every request under `/api/patients` goes through one guard (`middleware/patientAccess.js`, rules in
`config/access.js`, decision in `services/access.service.js`). **Deny by default:** a request is allowed only when
all of these hold, read from the database on every request:

1. **Hospital:** the patient belongs to the user's hospital (another hospital's patient looks like a missing one).
2. **Role:** the role may do this action. ADMIN has no clinical access at all.
3. **Purpose:** the caller sends the purpose in the `X-Purpose` header and it must be one of the role's purposes.
4. **Department:** the user's department is of the kind the role needs (CLINICAL, PHARMACY, LABORATORY, RECEPTION).
5. **Relationship and status:** the patient is admitted, and the role has its link to the patient:

| Role | Purpose | Link to the patient | Sees | May add or change |
| --- | --- | --- | --- | --- |
| DOCTOR | TREATMENT | active assignment, same department | all clinical data | notes, prescriptions, lab orders |
| NURSE | TREATMENT | active assignment, same department | vitals, care notes, medications | vitals, care notes |
| PHARMACIST | MEDICATION_REVIEW | a PENDING prescription | prescriptions, allergies | mark a prescription DISPENSED |
| LAB_CHEMIST | LAB_WORK | an ORDERED lab order | lab orders and results | add a result (order becomes COMPLETED) |
| RECEPTIONIST | REGISTRATION | any admitted patient of the hospital | name, contact, admission | nothing |

- Each role has its own explicit list of returned fields (`repositories/clinical.repository.js`); a field that is
  not listed is never returned.
- Every refusal is the same `403 ACCESS_DENIED`, whatever the reason, so the answer does not reveal whether a
  patient exists. The access check runs before the body is validated, so a refused person learns nothing from
  validation errors. The real reason is kept for the audit log.
- Pharmacist and lab access ends when no open work remains (the last prescription is dispensed, the last ordered
  test has a result). Doctor and nurse access ends when the assignment ends or the patient is discharged.
- The guard decides, then the action runs a moment later: an assignment ended in between could still allow one
  last action (milliseconds). Dispensing and adding a result are single atomic updates, so they cannot happen twice.
- A role can have only one purpose for now. The check still runs, so adding purposes later needs no new code path.

## Audit log (module D)

- **Admin actions are recorded too:** approve, reject, create patient, assign, unassign and discharge. Each one
  runs in a single database transaction together with its audit entry, so **either both are saved or neither is**:
  if the entry cannot be written, the action does not happen (`503 AUDIT_UNAVAILABLE`). An action that is refused
  (for example another hospital's patient, a duplicate assignment, a wrong department) changes nothing and is
  recorded as `DENIED` with the real reason. The entry names the admin, the patient and the staff member concerned
  (`targetUserId`) and a short `detail` such as `role=NURSE; department=Cardiology`. Both are sealed in the hash.
  Requests that fail input validation (400) or come from a non-admin (403) never reach the action and leave no entry.
- **What is recorded for patient records:** every request to `/api/patients` (list, view, each kind of add, dispense, add result), allowed
  or denied: user, role, hospital, the patient id that was asked for, time, action, purpose, result, the real
  reason for a denial, and the IP address. No clinical text is ever stored. The purpose header is stored only if it is
  one of the known purposes. An admin reading or verifying the log is recorded too.
- **No record, no access:** the guard writes the entry **before** the request goes on. If the entry cannot be
  written, the request is refused with `503 AUDIT_UNAVAILABLE`, even one that would have been allowed, and
  no data is returned or changed. Errors while deciding count as a refusal and are logged as such.
- **Hash chain per hospital:** each entry has a number (1, 2, 3, ... no gaps) and stores the hash of the entry before
  it. Its own hash is an HMAC-SHA256 (key `AUDIT_HMAC_KEY`, kept outside the database) over all its fields and that
  previous hash. Someone who edits the database can therefore not fix up the chain without the key.
- **Safe under parallel requests:** adding an entry takes a per-hospital database lock, reads the last hash and
  inserts, in one transaction, so parallel requests line up and the chain never forks. Other hospitals do not wait.
- **Append-only:** database triggers refuse `UPDATE`, `DELETE` and `TRUNCATE` on the table (so even wiping a development database with `TRUNCATE ... CASCADE` is refused). The application has no code that
  changes or removes an entry.
- **Verify:** `GET /admin/audit/verify` walks the whole chain and reports the first entry that was changed, is
  missing, or has a broken link. The "Audit log" page shows it with a button.
- **Not covered:** requests without a valid login (401) are not recorded, because there is no user to name. The
  log covers patient-record requests and the six admin actions above, not other reads such as the admin's patient list.
  Removing the **newest** entries cannot be detected, because nothing later points back at them (keep copies of the
  latest entry number and hash somewhere else if that matters). Someone with both the database and the key can
  rebuild the whole chain. The table's owner or a database superuser can drop the triggers; running the application under a database role that only has SELECT and INSERT on `AuditLog` would close that gap (not set up here). Ids in the log are kept in lower case so that the seal is the same however a caller writes an id.

## Known limitations

- **No emergency (break-glass) access.** Access to a patient is strictly deny by default. If a patient needs urgent
  care from staff who are not assigned, an admin must assign them first. An override that is always logged could
  be added later.

- **Email one-time codes are a weaker second step than an authenticator app.** Someone who knows the password
  and can read the user's mailbox gets in, and a code can be phished by a fake login page. Use a mailbox with its
  own strong protection.
- **A lost mailbox cannot be fixed by an admin.** There is no feature to change a user's email address, and no
  password change or reset yet (later phase). Choose the seed admin's password carefully.
- **A user who knows only the password can use up that user's hourly code allowance** (10 codes per hour) and
  cause the 15-minute lockout by failing codes. That is the price of limiting guessing and email flooding.
- **Lockout by email can be used to annoy a user:** anyone can lock a known email for 15 minutes by failing five
  times (passwords and codes share the counter).
- **Resend works only while the current code is valid.** After 5 minutes, or once the 5 tries are used, the user
  logs in again. A login that is never finished leaves an unused row until a new login replaces it (no cleanup job).
- **Two browser tabs and refresh:** refresh tokens rotate. If two tabs refresh at the same instant with the same
  token, one may lose and be logged out (the client shares one refresh per tab, not across tabs).
- **The authenticator-app data is gone for good.** The email-code migration deletes all TOTP secrets and recovery
  codes. The `MfaReset` table (history of old resets) is kept, and nothing writes to it any more.
- **Safari and `Secure` cookies on localhost:** Safari may refuse `Secure` cookies on plain `http://localhost`.
  For local development only, set `COOKIE_SECURE=false`. Production refuses to start with `false`.
- **Raw SQL and time zones:** Prisma stores timestamps in UTC, but the database `now()` follows the server time
  zone. In hand-written SQL use `now() AT TIME ZONE 'utc'`.
- **No alerts yet** for repeated failures or logins (later phases).
- **Not tested:** real email delivery (SMTP), Firefox/Safari, a real phone keyboard, accessibility audits, and load
  behaviour. The password-correct step is logged as a success in `LoginAttempt` before the code is checked; the
  code step writes its own row.
- The in-memory rate limit counters reset when the server restarts and are per process (a shared store such as
  Redis would be needed for several servers). The per-user hourly cap and the lockout are in the database and are
  shared.

## Deployment and handover

All values below are placeholders. Write the real ones only into the host's secret store or a git-ignored `.env`,
never into the repository, chat or tickets.

### 1. Environment variables

Server (`server/.env` or the host's environment):

| Variable | Production | Value and how to get it |
| --- | --- | --- |
| `NODE_ENV` | required | `production`. Turns on the production checks below. |
| `PORT` | optional | Port the API listens on. Default `4000`. |
| `TRUST_PROXY` | required behind a proxy | Number of reverse proxies in front of the API, e.g. `1` for one load balancer. `0` only if clients connect directly. A wrong number lets clients fake their IP and dodge rate limits. |
| `CLIENT_ORIGIN` | required | `https://<your-app-domain>`: exactly one origin, no trailing slash. Used for CORS and the CSRF origin check. |
| `DATABASE_URL` | required | `postgresql://<USER>:<PASSWORD>@<HOST>:5432/<DATABASE>` (add `?sslmode=require` if your provider needs TLS). |
| `TEST_DATABASE_URL` | not on the server | Only for `npm test` on a developer machine. Never point it at a real database. |
| `JWT_ACCESS_SECRET` | required | 32+ random characters. `openssl rand -base64 48`. Changing it logs everyone out. |
| `OTP_HMAC_KEY` | required | 32+ random characters. `openssl rand -base64 32`. Changing it only invalidates codes that are waiting to be entered. Use a different value from `JWT_ACCESS_SECRET` and from other environments. |
| `AUDIT_HMAC_KEY` | required | 32+ random characters. `openssl rand -base64 32`. Store it apart from the database (for example only in the host's secret store). **Do not change or lose it**: verification of existing entries would fail. Use a different value from the other secrets. |
| `OTP_DEMO_MODE` | must be `false` | `false` (or leave it out). The server will not start with `true` in production. |
| `COOKIE_SECURE` | must be `true` | `true` (the default). Production refuses `false`. |
| `SMTP_HOST` | required | Mail server host name, e.g. `<smtp.your-provider.example>`. Production refuses to start without it. |
| `SMTP_PORT` | optional | `587` (default, STARTTLS) or `465` (TLS from the start). |
| `SMTP_USER`, `SMTP_PASS` | usually required | The SMTP account name and password or API key from your mail provider. |
| `MAIL_FROM` | recommended | `"Hospital Platform <no-reply@<your-domain>>"`: an address on a domain you control. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_NAME`, `SEED_ADMIN_PASSWORD` | only while seeding | See "First admin" below. Remove `SEED_ADMIN_PASSWORD` afterwards. |

Client (set when building, because Vite bakes it into the files): `VITE_API_URL=https://<your-api-domain>/api`.

Generate each secret separately, once per environment, and store it in a password manager or the host's secret
store. Do not reuse the development values.

### 2. Email (SMTP) setup

1. Pick a mail provider that offers SMTP and create an SMTP account or API key for this app only.
2. Use a sender address on your own domain and add the provider's SPF and DKIM records (and a DMARC record) in
   DNS. Without them, login codes are likely to land in spam.
3. Set `SMTP_HOST`, `SMTP_PORT` (587 or 465), `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM`. In production, on port 587
   the server requires TLS (STARTTLS) and verifies the certificate.
4. Start the API, then register a test user with a mailbox you can read and complete a login: both the
   registration link and the login code must arrive within a few seconds. If sending fails, users see "Could not
   send the code" and nothing is stored as a usable challenge; the server logs `Could not send login code email`
   (without the address or the code).

### 3. Database and build

```bash
cd server && npm ci
npm run db:deploy            # applies the migrations. Never use `db:migrate` (development only) in production.
cd ../client && npm ci
VITE_API_URL=https://<your-api-domain>/api npm run build     # serve client/dist over HTTPS
cd ../server && npm start    # run behind a reverse proxy that terminates HTTPS
```

- Back up the database before `db:deploy`: the `email_otp` migration permanently deletes authenticator secrets
  and recovery codes.
- The refresh cookie is `SameSite=Strict`, so the app and the API must be on the same site (for example
  `app.example.com` and `api.example.com`). Different registrable domains will not keep users logged in.
- HTTPS is required everywhere: the refresh cookie is `Secure`.

### 4. First admin with a real mailbox

The login code is emailed, so the first admin's email must be a mailbox they can read.

1. The seed creates one hospital with the code `HSP001` named "Synthetic General Hospital" and four departments.
   For a real hospital, edit `HOSPITAL_CODE`, the name and `DEPARTMENTS` in `server/prisma/seed.js` before
   deploying. Staff type the hospital code when they register.
2. On the server set `SEED_ADMIN_EMAIL=<admin-mailbox@your-domain>`, `SEED_ADMIN_NAME="<Full Name>"` and
   `SEED_ADMIN_PASSWORD=<a long unique password, 12+ characters>` (generate one in a password manager).
3. Run `npm run db:seed` once (it is safe to run again and will not change an existing admin).
4. **Remove `SEED_ADMIN_PASSWORD` from the environment** and restart, so the password is not left on the server.
5. Open `https://<your-app-domain>/login`, enter the email and password, and type the code from the mailbox.
   There is no password-change feature yet, so keep the password in a password manager.
6. The admin then approves staff from the Review registrations page. Staff register themselves with their own
   work email and the hospital code.

### 5. Turning demo mode off

Demo mode is for development and demonstrations only.

1. Set `OTP_DEMO_MODE=false` (or delete the line) in the server environment and restart. In production the
   server will not start if it is `true`.
2. Check the startup log: the line `WARNING: OTP_DEMO_MODE is on` must not appear.
3. Log in once and check that the screen has no "Demo mode" box, and that the login response has no `demoOtp`
   field (browser developer tools, Network tab) and that the code arrives by email.

### 6. Before going live

- [ ] `NODE_ENV=production`, `COOKIE_SECURE=true`, `OTP_DEMO_MODE=false`, `TRUST_PROXY` matches the real proxies.
- [ ] Secrets are unique to production and are not in git, in the chat or in screenshots.
- [ ] HTTPS on both the app and the API; app and API on the same site.
- [ ] SMTP works end to end; SPF, DKIM and DMARC are set.
- [ ] Database backed up; `npm run db:deploy` done; first admin can log in with an emailed code.
- [ ] `npm test` passed on a developer machine (never against the production database).
