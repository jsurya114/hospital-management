import { PrismaPg } from '@prisma/adapter-pg';
import prismaPkg from '@prisma/client';
import { env } from './env.js';

const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });
const { PrismaClient } = prismaPkg;
export const prisma = new PrismaClient({ adapter });
