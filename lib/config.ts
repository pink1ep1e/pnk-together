export const appOrigin = process.env.TOGETHER_URL || "http://localhost:3000";
export const idOrigin = process.env.PNK_ID_URL || "http://localhost:3100";
export const idInternal = process.env.PNK_ID_INTERNAL_URL || idOrigin;
export const clientId = process.env.PNK_ID_CLIENT_ID || "pnk-together";
export const callbackUrl = new URL("/api/auth/callback/pnk-id", appOrigin).href;
export const ssoEnabled = process.env.PNK_ID_ENABLE_SSO === "1";
export const ssoGuardCookie = "together_sso_guard";
export const ssoGuardAge = 120;

export const cookieOptions = {
  httpOnly: true,
  secure: new URL(appOrigin).protocol === "https:",
  sameSite: "lax" as const,
  path: "/",
};

export function returnPath(value: string | null | undefined) {
  return value === "/create" || (value && /^\/room\/[A-Za-z0-9_-]{24}$/.test(value))
    ? value
    : "/";
}

export function loginHref(next = "/", silent = false) {
  const search = new URLSearchParams({ next });
  if (silent) search.set("prompt", "none");
  return `/api/auth/start?${search}`;
}
