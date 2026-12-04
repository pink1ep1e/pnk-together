import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

type Account = { id: string; name: string; email: string };
export type LinkedAccount = Account;

export type AccountLink =
  | { kind: "sync" | "add"; state: string }
  | { kind: "logout"; state: string; accountIds: string[] }
  | { kind: "switch"; state: string; accountId: string }
  | { kind: "synced"; state: string; accounts: LinkedAccount[] }
  | { kind: "logged-out" | "unavailable"; state: string };

function key() {
  const raw = process.env.PNK_MAIL_LINK_KEY;
  return raw && /^[\w-]{43}$/.test(raw) ? Buffer.from(raw, "base64url") : null;
}

export const accountLinkEnabled = () => Boolean(key());

export function sealAccountLink(value: AccountLink) {
  const secret = key();
  if (!secret) throw new Error("Missing PNK_MAIL_LINK_KEY");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  const age = value.kind === "add" ? 20 * 60_000 : 120_000;
  const data = Buffer.concat([cipher.update(JSON.stringify({ value, expires: Date.now() + age })), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

export function readAccountLink(token: string | null): AccountLink | null {
  const secret = key();
  if (!secret || !token || !/^[\w-]{40,9500}$/.test(token)) return null;
  try {
    const bytes = Buffer.from(token, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", secret, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const { value, expires } = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
    if (typeof expires !== "number" || Date.now() >= expires || !/^[\w-]{43}$/.test(value?.state)) return null;
    return value;
  } catch {
    return null;
  }
}
