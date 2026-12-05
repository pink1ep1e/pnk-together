import { NextRequest, NextResponse } from "next/server";
import { accountLinkEnabled } from "@/lib/account-link";
import { appOrigin, returnPath } from "@/lib/config";
import { accountMenuUrl, accountPopupResult, linkedAccounts, mailRedirect } from "@/lib/mail-accounts";
import { getSession, sessionCookie } from "@/lib/session.mjs";

export async function GET(req: NextRequest) {
  const session = await getSession(req.cookies.get(sessionCookie)?.value);
  if (!session) return NextResponse.json({ accounts: [], needsSync: false });
  const enabled = accountLinkEnabled();
  const path = returnPath(req.nextUrl.searchParams.get("next"));
  if (req.nextUrl.searchParams.get("sync") === "1" && enabled) {
    return mailRedirect({ kind: "sync" }, path, session.hash, req.nextUrl.searchParams.get("popup") === "1");
  }
  const checkedAt = session.mailCheckedAt?.getTime() ?? 0;
  return NextResponse.json({
    accounts: enabled ? linkedAccounts(session.mailAccounts) : [],
    needsSync: enabled && Date.now() - checkedAt > 120_000,
    linked: enabled,
    userId: session.userId,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== new URL(appOrigin).origin) return new NextResponse(null, { status: 403 });
  const session = await getSession(req.cookies.get(sessionCookie)?.value);
  if (!session || !accountLinkEnabled()) return new NextResponse(null, { status: 401 });
  const form = await req.formData();
  const path = returnPath(String(form.get("next") ?? ""));
  const accounts = linkedAccounts(session.mailAccounts);
  const accountId = form.get("accountId");
  const popup = form.get("popup") === "1";
  if (form.get("action") === "add") return mailRedirect({ kind: "add" }, path, session.hash);
  if (form.get("action") === "logout" && accounts.length) {
    return mailRedirect({ kind: "logout", accountIds: accounts.map(({ id }) => id) }, path, session.hash);
  }
  if (typeof accountId === "string" && accounts.some(({ id }) => id === accountId)) {
    return mailRedirect({ kind: "switch", accountId }, path, session.hash, popup);
  }
  if (popup) return accountPopupResult(false);
  return NextResponse.redirect(accountMenuUrl(path, "unavailable"), 303);
}
