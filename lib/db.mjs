import { PrismaClient } from "@prisma/client";

const registry = /** @type {typeof globalThis & { togetherPrisma?: PrismaClient }} */ (globalThis);
export const db = registry.togetherPrisma ??= new PrismaClient();
