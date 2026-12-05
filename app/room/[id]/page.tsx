import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db.mjs";
import { roomExpiresAt } from "@/lib/room-lifetime.mjs";
import { idOrigin } from "@/lib/config";
import type { Source } from "@/lib/media";
import { RoomClient } from "./room-client";

export const metadata = { title: "Комната просмотра", robots: "noindex, nofollow", referrer: "origin" };

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w-]{24}$/.test(id)) notFound();
  const record = await db.room.findUnique({
    where: { id }, select: { id: true, title: true, ownerId: true, source: true, createdAt: true },
  });
  if (!record) notFound();
  if (roomExpiresAt(record.createdAt) <= Date.now()) {
    return <main className="center-layout"><div className="center-card">
      <h1>Комната закрыта</h1><p>Комнаты доступны 7 дней с момента создания.</p>
      <a className="button primary" href="/">Вернуться на главную</a>
    </div></main>;
  }
  const user = await currentUser();
  if (!user) redirect(`/api/auth/guest?next=${encodeURIComponent(`/room/${id}`)}`);
  const ban = await db.roomBan.findUnique({ where: { roomId_userId: { roomId: id, userId: user.id } } });
  if (ban) return <main className="center-layout"><div className="center-card">
    <h1>Доступ закрыт</h1><p>Ведущий исключил вас из комнаты.</p>
    <a className="button primary" href="/">Вернуться на главную</a>
  </div></main>;
  return <RoomClient room={{ ...record, source: record.source as Source }} user={user} identityOrigin={idOrigin} />;
}
