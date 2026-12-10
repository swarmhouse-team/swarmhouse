import { getTestPrisma } from '../support/test-database';

/** Deletes warehouse rows in foreign-key order. It connects only when called. */
export async function cleanWarehouseTables(): Promise<void> {
  const prisma = getTestPrisma();
  for (const id of ['owner', 'observer', 'visitor']) {
    await prisma.user.upsert({
      where: { id },
      update: {},
      create: { id, email: id + '@fixture.invalid', name: id, passwordHash: 'unused' },
    });
  }
  await prisma.$transaction([
    prisma.warehouseMapRecord.deleteMany(),
    prisma.warehouseRecord.deleteMany(),
  ]);
}
