// Loaded before every test file (node --import). It points the app at the TEST database
// and sets fixed test settings BEFORE any application code reads the environment.
import crypto from 'node:crypto';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Set TEST_DATABASE_URL in .env (a database named *_test).');
const dbName = decodeURIComponent(new URL(url).pathname.slice(1));
if (!/^[a-z0-9_]+_test$/.test(dbName)) throw new Error(`Refusing to run tests on "${dbName}": the name must end in _test.`);

process.env.DATABASE_URL = url;
process.env.NODE_ENV = 'test';
process.env.TRUST_PROXY = '1'; // each test sends its own X-Forwarded-For, so per-IP rate limits do not collide
process.env.COOKIE_SECURE = 'true';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
delete process.env.SMTP_HOST;
// Random per run: these keys only ever protect throwaway test data.
process.env.JWT_ACCESS_SECRET = crypto.randomBytes(48).toString('base64');
process.env.OTP_HMAC_KEY = crypto.randomBytes(32).toString('base64');
process.env.AUDIT_HMAC_KEY = crypto.randomBytes(32).toString('base64');
delete process.env.OTP_DEMO_MODE; // tests choose it themselves
