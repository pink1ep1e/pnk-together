import { NextRequest, NextResponse } from "next/server";
import { appOrigin, callbackUrl, clientId, cookieOptions, idInternal, returnPath, ssoGuardAge, ssoGuardCookie } from "@/lib/config";
import { db } from "@/lib/db.mjs";
import { accountMenuUrl, accountPopupResult, mailLinkCookie } from "@/lib/mail-accounts";
import { createSession, digest, getSession, sessionAge, sessionCookie } from "@/lib/session.mjs";

export async function GET(req: NextRequest) {
  const state = req.nextUrl.searchParams.get("state") ?? "";
  const code = req.nextUrl.searchParams.get("code");
  const stateCookie = `together_oauth_${state}`;
  const value = /^[\w-]{43}$/.test(state) ? req.cookies.get(stateCookie)?.value : undefined;
  let intent: { next: string; accountId?: string; linked: boolean; popup?: boolean } | null = null;
  try {
    if (value?.startsWith("{")) intent = JSON.parse(value);
  } catch {
    return NextResponse.redirect(new URL("/?auth=failed", appOrigin));
  }
  const next = intent?.next ?? value;
  const failure = intent?.popup ? accountPopupResult(false)
    : NextResponse.redirect(intent?.linked ? accountMenuUrl(intent.next, "unavailable") : new URL("/?auth=failed", appOrigin));
  if (!next) return failure;
  failure.cookies.set(stateCookie, "", { ...cookieOptions, maxAge: 0 });
  if (intent?.linked) failure.cookies.set(mailLinkCookie(state), "", { ...cookieOptions, maxAge: 0 });
  if (!code && req.nextUrl.searchParams.get("error") === "login_required") {
    if (intent?.linked) return failure;
    const guest = NextResponse.redirect(new URL(returnPath(next), appOrigin));
    guest.cookies.set(stateCookie, "", { ...cookieOptions, maxAge: 0 });
    guest.cookies.set(ssoGuardCookie, "1", { ...cookieOptions, maxAge: ssoGuardAge });
    return guest;
  }
  const secret = process.env.PNK_ID_CLIENT_SECRET;
  if (!code || !secret) return failure;

  try {
    const tokenResponse = await fetch(new URL("/api/oauth/token", idInternal), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "authorization_code", code, redirect_uri: callbackUrl,
        client_id: clientId, client_secret: secret,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const tokenResult = await tokenResponse.json();
    const token = tokenResult.data?.access_token ?? tokenResult.access_token;
    if (!tokenResponse.ok || typeof token !== "string") {
      console.warn("PNK ID token exchange failed", tokenResponse.status);
      return failure;
    }
    const profileResponse = await fetch(new URL("/api/oauth/userinfo", idInternal), {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    const profile = (await profileResponse.json()).data;
    if (!profileResponse.ok || typeof profile?.sub !== "string" || !profile.sub) {
      console.warn("PNK ID profile request failed", profileResponse.status);
      return failure;
    }
    if (intent?.accountId && intent.accountId !== profile.sub) return failure;
    const name = [profile.name, profile.preferred_username]
      .find((value) => typeof value === "string" && value.trim())?.trim().slice(0, 80) || "Участник";
    const email = typeof profile.email === "string" && profile.email.length <= 254 ? profile.email.trim() || null : undefined;
    await db.user.upsert({
      where: { id: profile.sub }, update: { name, email }, create: { id: profile.sub, name, email },
    });
    const previous = req.cookies.get(sessionCookie)?.value;
    const previousSession = intent?.linked ? await getSession(previous) : null;
    if (intent?.linked) {
      const link = JSON.parse(req.cookies.get(mailLinkCookie(state))?.value || "{}");
      if (!previousSession || link.hash !== previousSession.hash || link.kind !== (intent.accountId ? "switch" : "add")) return failure;
    }
    const session = await createSession(profile.sub);
    if (previousSession?.mailAccounts != null) {
      await db.session.update({ where: { hash: digest(session) }, data: {
        mailAccounts: previousSession.mailAccounts, mailCheckedAt: previousSession.mailCheckedAt,
      } });
    }
    if (previous) await db.session.deleteMany({ where: { hash: digest(previous) } });
    const add = intent?.linked && !intent.accountId;
    const res = intent?.popup ? accountPopupResult(true) : NextResponse.redirect(add
      ? new URL(`/api/auth/accounts?${new URLSearchParams({ sync: "1", next: returnPath(next) })}`, appOrigin)
      : intent?.linked ? accountMenuUrl(next) : new URL(returnPath(next), appOrigin));
    if (intent?.linked) res.cookies.set(mailLinkCookie(state), "", { ...cookieOptions, maxAge: 0 });
    res.cookies.set(stateCookie, "", { ...cookieOptions, maxAge: 0 });
    res.cookies.set(ssoGuardCookie, "", { ...cookieOptions, maxAge: 0 });
    res.cookies.set(sessionCookie, session, { ...cookieOptions, maxAge: sessionAge });
    return res;
  } catch (error) {
    console.error("PNK ID callback failed", error instanceof Error ? error.name : "UnknownError");
    return failure;
  }
}
