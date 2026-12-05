import { NextRequest, NextResponse } from "next/server";
import { readAccountLink } from "@/lib/account-link";
import { appOrigin, cookieOptions, ssoGuardCookie } from "@/lib/config";
import { db } from "@/lib/db.mjs";
import { accountMenuUrl, accountPopupResult, linkedAccounts, mailLinkCookie } from "@/lib/mail-accounts";
import { getSession, sessionCookie } from "@/lib/session.mjs";

export async function GET(req: NextRequest) {
  const result = readAccountLink(req.nextUrl.searchParams.get("result"));
  const session = await getSession(req.cookies.get(sessionCookie)?.value);
  if (!result || !session) return NextResponse.redirect(new URL("/", appOrigin), 303);
  const cookie = mailLinkCookie(result.state);
  const raw = req.cookies.get(cookie)?.value;
  if (!raw) return NextResponse.redirect(new URL("/", appOrigin), 303);
  let state;
  try { state = JSON.parse(raw) as { next: string; hash: string; kind: string; popup?: boolean }; }
  catch { return new NextResponse(null, { status: 400 }); }
  const { next, hash, kind } = state;
  if (hash !== session.hash) return NextResponse.redirect(new URL("/", appOrigin), 303);
  const loggedOut = kind === "logout" && result.kind === "logged-out";
  const synced = kind === "sync" && result.kind === "synced";
  const res = state.popup ? accountPopupResult(synced)
    : NextResponse.redirect(loggedOut ? new URL("/", appOrigin) : accountMenuUrl(next, synced ? undefined : "unavailable"), 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  res.cookies.set(cookie, "", { ...cookieOptions, maxAge: 0 });
  if (loggedOut) {
    await db.session.deleteMany({ where: { hash: session.hash } });
    res.cookies.set(sessionCookie, "", { ...cookieOptions, maxAge: 0 });
    res.cookies.set(ssoGuardCookie, "1", cookieOptions);
  } else if (synced) {
    const accounts = linkedAccounts(result.accounts);
    await db.session.updateMany({ where: { hash: session.hash }, data: { mailAccounts: accounts, mailCheckedAt: new Date() } });
  }
  return res;
}
