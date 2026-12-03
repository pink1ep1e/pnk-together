"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { loginHref } from "@/lib/config";
import { db } from "@/lib/db.mjs";
import { parseSource } from "@/lib/media";

export async function createRoom(_: string, form: FormData) {
  const user = await currentUser();
  if (!user) redirect(loginHref("/create"));
  const source = parseSource(String(form.get("source") ?? "").trim());
  if (!source) return "Вставьте HTTPS-ссылку на YouTube, VK Видео, RUTUBE или прямую ссылку на MP4 или WebM.";
  const title = String(form.get("title") ?? "").trim();
  if (title.length > 80) return "В названии должно быть не больше 80 символов.";
  const id = randomBytes(18).toString("base64url");
  await db.room.create({ data: { id, title: title || "Комната просмотра", source, ownerId: user.id } });
  redirect(`/room/${id}`);
}
