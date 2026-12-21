import { createPrismaClient } from "@queuedesk/shared/prisma";
import type { PrismaClient } from "@queuedesk/shared/prisma";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

let cachedPrisma: PrismaClient | undefined;

export function getPrisma(): PrismaClient {
  if (cachedPrisma) {
    return cachedPrisma;
  }

  if (globalForPrisma.prisma) {
    cachedPrisma = globalForPrisma.prisma;
    return cachedPrisma;
  }

  cachedPrisma = createPrismaClient();

  if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = cachedPrisma;
  }

  return cachedPrisma;
}
