import { cookies } from "next/headers";
import { getSession, sessionCookie } from "./session.mjs";
import { ssoEnabled, ssoGuardCookie } from "./config";

export async function currentUser() {
  const jar = await cookies();
  return (await getSession(jar.get(sessionCookie)?.value))?.user ?? null;
}

export async function canAutoSignIn() {
  return ssoEnabled && Boolean(process.env.PNK_ID_CLIENT_SECRET) && !(await cookies()).has(ssoGuardCookie);
}
