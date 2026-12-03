import { cookies } from "next/headers";
import { getSession, sessionCookie } from "./session.mjs";

export async function currentUser() {
  const jar = await cookies();
  return (await getSession(jar.get(sessionCookie)?.value))?.user ?? null;
}
