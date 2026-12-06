import { createHash } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import Image from "next/image";
import { Avatar } from "@/components/avatar";
import { Header } from "@/components/header";
import { Icon } from "@/components/icon";
import { currentUser } from "@/lib/auth";
import { idOrigin, loginHref } from "@/lib/config";
import { db } from "@/lib/db.mjs";
import { viewingAchievements, type Achievement } from "@/lib/achievements";
import { parseSource } from "@/lib/media";
import { roomExpiresAt } from "@/lib/room-lifetime.mjs";
import { roomMediaTitle, validProfileId, watchDay, watchingStreak } from "@/lib/social.mjs";
import { friendshipAction } from "./actions";
import { WatchHistory } from "./history";

export const metadata = { title: "Профиль · Together", robots: "noindex, nofollow" };
const personSelect = { id: true, name: true } as const;
const profilePath = (id: string) => `/profile/${encodeURIComponent(id)}`;
const registrationDate = new Intl.DateTimeFormat("ru", { dateStyle: "long", timeZone: "Europe/Moscow" });
const timeLabel = (seconds: number) => seconds >= 3600 ? `${Math.floor(seconds / 3600)} ч ${Math.floor(seconds % 3600 / 60)} мин`
  : seconds >= 60 || seconds === 0 ? `${Math.floor(seconds / 60)} мин` : `${seconds} с`;

function historySource(item: { key: string; sourceUrl: string | null }, own: boolean) {
  const anime = item.key.match(/^anime:(\d+):(\d+):(\d+)$/);
  const legacy = anime ? `https://kodikplayer.com/find-player?shikimoriID=${anime[1]}&season=${anime[2]}&episode=${anime[3]}` : item.key;
  const source = parseSource(item.sourceUrl || legacy);
  if (!source || own) return source;
  if (source.provider === "file" || source.provider === "peertube") return null;
  if (source.provider === "rutube" && new URL(source.url).searchParams.has("p")) return null;
  if (source.provider === "vk" && new URL(source.url).searchParams.has("hash")) return null;
  return source;
}

function FriendAction({ id, action, children }: { id: string; action: "request" | "accept" | "remove"; children: string }) {
  return <form action={friendshipAction}>
    <input type="hidden" name="profile" value={id} />
    <input type="hidden" name="action" value={action} />
    <button className={`button ${action === "remove" ? "secondary" : "primary"}`}>{children}</button>
  </form>;
}

function AchievementCards({ awards }: { awards: Achievement[] }) {
  return <ul className="profile-awards">{awards.map((award) => <li key={award.id} data-earned={award.earned}>
    <Image className="achievement-art" src={`/achievement-art/${award.art}.webp`} width={92} height={92} unoptimized alt="" />
    <div><strong>{award.title}</strong><small>{award.goal}</small>{award.earned && <span className="achievement-earned">Получено</span>}</div>
  </li>)}</ul>;
}

export default async function ProfilePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ friendNickname?: string; q?: string }>;
}) {
  const [{ id }, viewer, { friendNickname, q }] = await Promise.all([params, currentUser(), searchParams]);
  if (!validProfileId(id)) notFound();
  if (!viewer || viewer.isGuest) redirect(loginHref(profilePath(id)));
  const person = await db.user.findFirst({ where: { id, isGuest: false }, select: { ...personSelect, createdAt: true } });
  if (!person) notFound();
  const own = viewer.id === id;
  const request = friendNickname ?? q;
  const query = typeof request === "string" ? request.trim().slice(0, 40) : "";
  const [days, history, completed, links, ownedRooms, invitations, candidates] = await Promise.all([
    db.watchDay.findMany({ where: { userId: id }, orderBy: { day: "asc" }, select: { day: true, seconds: true } }),
    db.watchProgress.findMany({ where: { userId: id }, orderBy: { updatedAt: "desc" }, take: 30,
      select: { key: true, title: true, sourceUrl: true, season: true, episode: true, seconds: true, completedAt: true } }),
    db.watchProgress.findMany({ where: { userId: id, completedAt: { not: null } },
      select: { key: true, kind: true, seriesKey: true, season: true, episode: true } }),
    db.friendship.findMany({ where: { OR: [{ firstId: id }, { secondId: id }] },
      include: { first: { select: personSelect }, second: { select: personSelect } } }),
    own ? db.room.findMany({ where: { ownerId: id }, orderBy: { createdAt: "desc" }, take: 40 }) : [],
    own ? db.roomInvite.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 40,
      include: { room: { include: { owner: { select: personSelect } } } } }) : [],
    own && query.length >= 2 ? db.user.findMany({ where: { isGuest: false, id: { not: id }, name: { contains: query, mode: "insensitive" } },
      orderBy: { name: "asc" }, take: 15, select: personSelect }) : [],
  ]);
  const signedLinks = links.map((link) => ({ ...link, other: link.firstId === id ? link.second : link.first }));
  const friends = signedLinks.filter((link) => link.acceptedAt);
  const relation = signedLinks.find(({ other }) => other.id === viewer.id);
  const now = Date.now();
  const active = (room: { createdAt: Date }) => roomExpiresAt(room.createdAt) > now;
  const rooms = own ? ownedRooms : await db.room.findMany({ where: { ownerId: id }, orderBy: { createdAt: "desc" }, take: 40 });
  const friendsRooms = own && friends.length ? await db.room.findMany({
    where: { ownerId: { in: friends.map(({ other }) => other.id) }, bans: { none: { userId: id } } },
    include: { owner: { select: personSelect } }, orderBy: { createdAt: "desc" }, take: 40,
  }) : [];
  const blocked = own ? [] : await db.roomBan.findMany({ where: { userId: viewer.id, roomId: { in: rooms.map(({ id }) => id) } }, select: { roomId: true } });
  const seconds = days.reduce((total, day) => total + day.seconds, 0);
  const { current, longest } = watchingStreak(days.map(({ day }) => day), watchDay(new Date()));
  const movies = completed.filter((item) => item.kind === "movie").length;
  const episodes = completed.filter((item) => item.kind === "episode").length;
  const videos = completed.filter((item) => item.kind === "video").length;
  const awards = viewingAchievements(seconds, longest, completed).sort((a, b) => Number(b.earned) - Number(a.earned));
  const historyItems = history.map((item) => ({
    key: createHash("sha256").update(item.key).digest("base64url"),
    title: /^https?:\/\//i.test(item.title) ? "Видео без названия" : item.title,
    source: historySource(item, own),
    details: [
      ...(item.episode !== null ? [`Сезон ${item.season ?? 1}`, `Серия ${item.episode}`] : []),
      item.completedAt ? "Просмотрено" : "В процессе",
      timeLabel(item.seconds),
    ].join(" · "),
  }));
  return <>
    <Header user={viewer} identityOrigin={idOrigin} profile />
    <main className="wrap profile-layout" id="main">
      <header className="profile-header profile-card">
        <Avatar person={person} identityOrigin={idOrigin} />
        <div><h1>{person.name}</h1>{person.createdAt && <p>В Together с {registrationDate.format(person.createdAt)}</p>}</div>
        {!own && <div className="profile-actions">
          {!relation ? <FriendAction id={id} action="request">Добавить в друзья</FriendAction>
            : relation.acceptedAt ? <FriendAction id={id} action="remove">Убрать из друзей</FriendAction>
            : relation.requestedBy === viewer.id ? <FriendAction id={id} action="remove">Отменить заявку</FriendAction>
            : <FriendAction id={id} action="accept">Принять заявку</FriendAction>}
        </div>}
      </header>
      <section className="profile-stats" aria-label="Статистика просмотра">
        {[[timeLabel(seconds), "Время просмотра"], [movies, "Фильмы"], [episodes, "Серии"], [videos, "Видео"],
          [`${current} / ${longest}`, "Дней подряд · текущая / рекорд"]].map(([value, name]) =>
          <div className="profile-card" key={name}><strong>{value}</strong><span>{name}</span></div>)}
      </section>
      <section className="profile-card">
        <h2>Достижения <span>{awards.filter((award) => award.earned).length} из {awards.length}</span></h2>
        <AchievementCards awards={awards.slice(0, 6)} />
        <details className="profile-more-awards">
          <summary>Все достижения</summary>
          <AchievementCards awards={awards.slice(6)} />
        </details>
      </section>
      {own && invitations.some(({ room }) => active(room)) && <section className="profile-card">
        <h2>Приглашения</h2><ul className="profile-list">{invitations.filter(({ room }) => active(room)).map(({ room }) =>
          <li key={room.id}><span>{roomMediaTitle(room)}<small>{room.owner.name}</small></span><a className="button primary" href={`/room/${room.id}`}>Войти</a></li>)}</ul>
      </section>}
      <div className="profile-columns">
        <section className="profile-card">
          <h2>История просмотра</h2>
          {historyItems.length ? <WatchHistory items={historyItems} /> :
            <p className="profile-empty">Здесь появятся просмотренные фильмы, серии и видео.</p>}
        </section>
        <div className="profile-side">
          <section className="profile-card"><h2>Активные комнаты</h2>
            {rooms.some(active) || friendsRooms.some(active) ? <ul className="profile-list">
              {rooms.filter(active).map((room) => <li key={room.id}><span>{roomMediaTitle(room)}</span>
                {(own || relation?.acceptedAt) && !blocked.some((ban) => ban.roomId === room.id) &&
                  <a className="button secondary" href={`/room/${room.id}`}>Войти</a>}</li>)}
              {friendsRooms.filter(active).map((room) => <li key={room.id}><span>{roomMediaTitle(room)}<small>{room.owner.name}</small></span>
                <a className="button secondary" href={`/room/${room.id}`}>Войти</a></li>)}
            </ul> : <p className="profile-empty">Активных комнат пока нет.</p>}
          </section>
          <section className="profile-card">
            <h2>Друзья <span>{friends.length}</span></h2>
            {own && <form className="profile-search id-field" autoComplete="off">
              <input key={query} id="profile-friend-search" type="text" name="friendNickname" defaultValue={query} minLength={2} maxLength={40}
                placeholder=" " autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" />
              <label htmlFor="profile-friend-search">Поиск по нику</label>
              <button className="icon-button" aria-label="Найти"><Icon name="SearchIcon" /></button>
            </form>}
            <ul className="profile-list">
              {own && signedLinks.filter((link) => !link.acceptedAt && link.requestedBy !== id).map(({ other }) =>
                <li key={other.id}><a href={profilePath(other.id)}>{other.name}<small>Входящая заявка</small></a><FriendAction id={other.id} action="accept">Принять</FriendAction></li>)}
              {(own && query.length >= 2 ? candidates : friends.map(({ other }) => other)).map((item) =>
                <li key={item.id}><a className="profile-person" href={profilePath(item.id)}><Avatar person={item} identityOrigin={idOrigin} />{item.name}</a></li>)}
            </ul>
            {own && query.length >= 2 && !candidates.length && <p className="profile-empty">Пользователи не найдены.</p>}
            {!query && !friends.length && <p className="profile-empty">Список друзей пока пуст.</p>}
          </section>
        </div>
      </div>
    </main>
  </>;
}
