import { randomBytes, randomInt } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { appOrigin, cookieOptions, returnPath } from "@/lib/config";
import { db } from "@/lib/db.mjs";
import { roomExpiresAt } from "@/lib/room-lifetime.mjs";
import { createSession, getSession, sessionAge, sessionCookie } from "@/lib/session.mjs";

const names = ["Лис", "Кот", "Енот", "Сокол", "Барс", "Панда", "Филин", "Выдра", "Ёж", "Кит"];

export async function GET(req: NextRequest) {
  const next = returnPath(req.nextUrl.searchParams.get("next"));
  if (!next.startsWith("/room/")) return new NextResponse(null, { status: 404 });
  const room = await db.room.findUnique({ where: { id: next.slice(6) }, select: { createdAt: true } });
  if (!room || roomExpiresAt(room.createdAt) <= Date.now()) return NextResponse.redirect(new URL(next, appOrigin), 303);
  const res = NextResponse.redirect(new URL(next, appOrigin), 303);
  res.headers.set("Cache-Control", "private, no-store");
  if (await getSession(req.cookies.get(sessionCookie)?.value)) return res;

  const token = await db.$transaction(async (database: Prisma.TransactionClient) => {
    const id = `guest_${randomBytes(18).toString("base64url")}`;
    const name = `${names[randomInt(names.length)]} ${randomInt(100, 1000)}`;
    await database.user.create({ data: { id, name, isGuest: true } });
    return createSession(id, database);
  });
  res.cookies.set(sessionCookie, token, { ...cookieOptions, maxAge: sessionAge });
  return res;
}
