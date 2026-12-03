import { PrismaClient } from "@prisma/client";

export const db = globalThis.togetherPrisma ??= new PrismaClient();
