import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { appOrigin, callbackUrl, cookieOptions, idOrigin, returnPath, ssoEnabled, ssoGuardAge, ssoGuardCookie } from "@/lib/config";

export function GET(req: NextRequest) {
  if (!process.env.PNK_ID_CLIENT_SECRET) {
    return NextResponse.redirect(new URL("/?auth=setup", appOrigin));
  }
  const state = randomBytes(32).toString("base64url");
  const next = returnPath(req.nextUrl.searchParams.get("next"));
  const silent = req.nextUrl.searchParams.get("prompt") === "none";
  const addAccount = !silent && req.nextUrl.searchParams.get("mode") === "add";
  if (silent && (!ssoEnabled || req.cookies.has(ssoGuardCookie))) {
    return NextResponse.redirect(new URL(next, appOrigin));
  }
  const useSso = ssoEnabled && !addAccount;
  const target = new URL(useSso ? "/v1/sso" : "/login", idOrigin);
  const continuation = new URL("/api/auth/continue", idOrigin);
  continuation.search = new URLSearchParams({ service: "together", redirect_uri: callbackUrl, state }).toString();
  target.search = useSso ? continuation.search : new URLSearchParams({
    service: "together", state, next: continuation.pathname + continuation.search,
  }).toString();
  if (addAccount) target.searchParams.set("mode", "add");
  if (silent) target.searchParams.set("prompt", "none");
  const res = NextResponse.redirect(target);
  res.cookies.set(`together_oauth_${state}`, next, { ...cookieOptions, maxAge: 20 * 60 });
  if (silent) res.cookies.set(ssoGuardCookie, "1", { ...cookieOptions, maxAge: ssoGuardAge });
  return res;
}
