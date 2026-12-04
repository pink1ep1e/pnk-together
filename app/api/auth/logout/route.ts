import { NextRequest, NextResponse } from "next/server";
import { appOrigin, cookieOptions, ssoGuardCookie } from "@/lib/config";
import { db } from "@/lib/db.mjs";
import { digest, sessionCookie } from "@/lib/session.mjs";

export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== new URL(appOrigin).origin) {
    return new NextResponse(null, { status: 403 });
  }
  const token = req.cookies.get(sessionCookie)?.value;
  if (token) await db.session.deleteMany({ where: { hash: digest(token) } });
  const res = NextResponse.redirect(new URL("/", appOrigin), 303);
  res.cookies.set(sessionCookie, "", { ...cookieOptions, maxAge: 0 });
  res.cookies.set(ssoGuardCookie, "1", cookieOptions);
  return res;
}
