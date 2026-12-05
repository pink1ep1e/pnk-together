"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { loginHref } from "@/lib/config";
import { db } from "@/lib/db.mjs";
import { parseSource } from "@/lib/media";
import { partnerSource } from "@/lib/media-source.mjs";
import { partnerEmbedUrl } from "@/lib/partner-embeds.mjs";
import { mediaInfo } from "@/lib/social.mjs";

export async function createRoom(_: string, form: FormData) {
  const user = await currentUser();
  if (!user || user.isGuest) redirect(loginHref("/create"));
  const source = parseSource(String(form.get("source") ?? "").trim());
  if (!source || (partnerSource(source.url) && !partnerEmbedUrl(source.url))) {
    return "Выберите видео из поиска или вставьте ссылку на поддерживаемый плеер, MP4 или WebM.";
  }
  const title = Array.from(String(form.get("title") ?? "").trim()).slice(0, 80).join("");
  const id = randomBytes(18).toString("base64url");
  await db.room.create({ data: { id, title: title || "Комната просмотра", source, ownerId: user.id,
    ...await mediaInfo(source, form.get("title"), form.get("kind"), form.get("key")) } });
  redirect(`/room/${id}`);
}
