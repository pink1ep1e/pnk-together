import { createHash, randomBytes } from "node:crypto";
import { db } from "./db.mjs";

export const sessionCookie = "together_session";
export const sessionAge = 7 * 24 * 60 * 60;
export const digest = (token) => createHash("sha256").update(token).digest("hex");

/** @param {string} userId @param {Pick<import("@prisma/client").PrismaClient, "session">} database */
export async function createSession(userId, database = db) {
  const token = randomBytes(32).toString("base64url");
  await database.session.create({
    data: { hash: digest(token), userId, expiresAt: new Date(Date.now() + sessionAge * 1000) },
  });
  return token;
}

export async function getSession(token) {
  if (!token || !/^[\w-]{43}$/.test(token)) return null;
  return db.session.findFirst({
    where: { hash: digest(token), expiresAt: { gt: new Date() } },
    include: { user: { select: { id: true, name: true, isGuest: true, email: true } } },
  });
}
