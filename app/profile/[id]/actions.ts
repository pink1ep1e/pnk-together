"use server";

import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db.mjs";
import { friendPair, validProfileId } from "@/lib/social.mjs";

export async function friendshipAction(form: FormData) {
  const viewer = await currentUser();
  const id = form.get("profile");
  if (!viewer || viewer.isGuest || typeof id !== "string" || !validProfileId(id) || id === viewer.id) return;
  const target = await db.user.findFirst({ where: { id, isGuest: false }, select: { id: true } });
  if (!target) return;
  const key = friendPair(viewer.id, id);
  const where = { firstId_secondId: key };
  const action = form.get("action");
  if (action === "request") {
    await db.friendship.upsert({ where, create: { ...key, requestedBy: viewer.id }, update: {} });
  } else if (action === "accept") {
    await db.friendship.updateMany({ where: { ...key, requestedBy: id, acceptedAt: null }, data: { acceptedAt: new Date() } });
  } else if (action === "remove") {
    await db.friendship.deleteMany({ where: key });
  }
  revalidatePath(`/profile/${encodeURIComponent(viewer.id)}`);
  revalidatePath(`/profile/${encodeURIComponent(id)}`);
}
