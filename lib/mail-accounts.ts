import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { accountLinkEnabled, sealAccountLink, type LinkedAccount } from "./account-link";
import { appOrigin, cookieOptions, returnPath } from "./config";

export const mailLinkCookie = (state: string) => `together_mail_${state}`;

export function linkedAccounts(value: unknown): LinkedAccount[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 10).flatMap((profile) => {
    if (!profile || typeof profile.id !== "string" || !/^[\w-]{1,80}$/.test(profile.id)
      || typeof profile.name !== "string" || !profile.name.trim()
      || typeof profile.email !== "string" || !profile.email.includes("@")) return [];
    return [{ id: profile.id, name: profile.name.trim().slice(0, 80), email: profile.email.trim().slice(0, 254) }];
  });
}

export function accountMenuUrl(next: string, notice?: string) {
  const url = new URL(returnPath(next), appOrigin);
  url.searchParams.set("accountMenu", notice || "1");
  return url;
}

export function accountPopupResult(success: boolean) {
  const nonce = randomBytes(18).toString("base64");
  return new NextResponse(`<!doctype html><html lang="ru"><meta charset="utf-8"><title>PNK Together</title>
<p>${success ? "Аккаунт переключён. Можно закрыть это окно." : "Не удалось переключить аккаунт. Можно закрыть это окно."}</p>
<script nonce="${nonce}">if(window.opener){window.opener.postMessage({type:"together-account",success:${success}},location.origin);window.close()}</script></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; frame-ancestors 'none'`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export function mailRedirect(
  action: { kind: "sync" | "add" } | { kind: "switch"; accountId: string } | { kind: "logout"; accountIds: string[] },
  path: string,
  hash: string,
  popup = false,
) {
  if (!accountLinkEnabled()) return NextResponse.redirect(accountMenuUrl(path, "unavailable"), 303);
  const state = randomBytes(32).toString("base64url");
  const target = new URL("/api/auth/together", process.env.PNK_MAIL_URL || "https://pnkmail.ru");
  target.searchParams.set("request", sealAccountLink({ ...action, state }));
  const res = NextResponse.redirect(target, 303);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  const maxAge = action.kind === "add" ? 20 * 60 : 120;
  res.cookies.set(mailLinkCookie(state), JSON.stringify({ next: returnPath(path), hash, kind: action.kind, popup }), { ...cookieOptions, maxAge });
  if (action.kind === "switch" || action.kind === "add") {
    res.cookies.set(`together_oauth_${state}`, JSON.stringify({
      next: returnPath(path), accountId: action.kind === "switch" ? action.accountId : undefined, linked: true, popup,
    }), { ...cookieOptions, maxAge });
  }
  return res;
}
