import {PrismaClient} from '@prisma/client';

/**
 * One Prisma client per process.
 *
 * Next's dev server re-evaluates modules on every edit, so the client is
 * cached on `globalThis` to avoid exhausting Postgres connections. The same
 * module is imported by `realtime/` and `worker/`, where the cache is a no-op.
 */
const globalForPrisma = globalThis as unknown as {prisma?: PrismaClient};

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/** Cheap liveness probe for `/api/health` and `/sa/health` (M10). */
export async function pingDatabase(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
