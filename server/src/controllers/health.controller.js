import { prisma } from '../config/prisma.js';

export async function healthController(_req, res) {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok', database: 'up' });
  } catch {
    // Deliberately no error details in the response or logs.
    res.status(503).json({ status: 'degraded', database: 'down' });
  }
}
