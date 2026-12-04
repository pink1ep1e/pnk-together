import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db.mjs";
import { idOrigin } from "@/lib/config";
import type { Source } from "@/lib/media";
import { RoomClient } from "./room-client";

export const metadata = { title: "Комната просмотра", robots: "noindex, nofollow", referrer: "origin" };

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w-]{24}$/.test(id)) notFound();
  const record = await db.room.findUnique({
    where: { id }, select: { id: true, title: true, ownerId: true, source: true },
  });
  if (!record) notFound();
  const user = await currentUser();
  if (!user) redirect(`/api/auth/guest?next=${encodeURIComponent(`/room/${id}`)}`);
  return <RoomClient room={{ ...record, source: record.source as Source }} user={user} identityOrigin={idOrigin} />;
}
