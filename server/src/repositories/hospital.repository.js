import { prisma } from '../config/prisma.js';

export function findHospitalByCode(hospitalCode) {
  return prisma.hospital.findUnique({ where: { hospitalCode } });
}
