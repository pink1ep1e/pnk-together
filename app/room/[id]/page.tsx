import { notFound, redirect } from "next/navigation";
import { canAutoSignIn, currentUser } from "@/lib/auth";
import { db } from "@/lib/db.mjs";
import { idOrigin, loginHref } from "@/lib/config";
import type { Source } from "@/lib/media";
import { Header } from "@/components/header";
import { Icon } from "@/components/icon";
import { RoomClient } from "./room-client";

export const metadata = { title: "Комната просмотра", robots: "noindex, nofollow", referrer: "origin" };

export default async function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\w-]{24}$/.test(id)) notFound();
  const next = `/room/${id}`;
  const user = await currentUser();
  if (!user && await canAutoSignIn()) redirect(loginHref(next, true));
  if (!user) return <><Header user={null} identityOrigin={idOrigin} next={next} />
    <main id="main" className="center-layout"><div className="center-card invite-card">
      <span className="step-icon"><Icon name="UsersIcon" size={24} /></span>
      <h1>Вас пригласили</h1>
      <p>Войдите через PNK ID, чтобы присоединиться к просмотру.</p>
      <a className="button primary" href={loginHref(next)}><Icon name="LoginIcon" /> Войти через PNK ID</a>
    </div></main>
  </>;
  const record = await db.room.findUnique({
    where: { id }, select: { id: true, title: true, ownerId: true, source: true },
  });
  if (!record) notFound();
  return <RoomClient room={{ ...record, source: record.source as Source }} user={user} identityOrigin={idOrigin} />;
}
