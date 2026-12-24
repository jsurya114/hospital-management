// Command-line MFA reset for a hospital ADMIN who lost their authenticator and recovery codes.
// Usage: npm run admin:reset-mfa -- admin@hsp001.example
// It is not an API on purpose: whoever can run it already has the server and its database credentials.
import { prisma } from '../src/config/prisma.js';
import { resetMfa } from '../src/repositories/mfa.repository.js';

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error('Usage: npm run admin:reset-mfa -- <admin email>');

  const userId = await resetMfa({
    where: { email, role: 'ADMIN', status: 'APPROVED' },
    resetById: null, // no logged-in person; the record says source = CLI
    source: 'CLI',
  });
  if (!userId) throw new Error('No approved admin with that email.');
  console.log('MFA reset. All sessions were revoked. The admin sets up MFA again at the next login.');
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
