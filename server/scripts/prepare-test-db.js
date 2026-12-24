// Creates the separate test database (if missing) and applies the migrations to it.
// It refuses to touch anything whose name does not end in "_test".
import { execFileSync } from 'node:child_process';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Set TEST_DATABASE_URL in .env (see .env.example). It must point to a database named *_test.');

const target = new URL(url);
const dbName = decodeURIComponent(target.pathname.slice(1));
if (!/^[a-z0-9_]+_test$/.test(dbName)) throw new Error(`Refusing: "${dbName}" does not look like a test database (must end in _test).`);
if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === target.pathname) {
  throw new Error('Refusing: TEST_DATABASE_URL is the same database as DATABASE_URL.');
}

// Connect to the default "postgres" database to create the test database if it does not exist.
const admin = new URL(url);
admin.pathname = '/postgres';
const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
if (exists.rowCount === 0) {
  await client.query(`CREATE DATABASE "${dbName}"`); // dbName is checked against a strict pattern above
  console.log(`Created database ${dbName}`);
}
await client.end();

execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url },
});
