import { notFound, redirect } from "next/navigation";
import { AchievementMark } from "@/components/achievement-mark";
import { Avatar } from "@/components/avatar";
import { Header } from "@/components/header";
import { Icon } from "@/components/icon";
import { currentUser } from "@/lib/auth";
import { idOrigin, loginHref } from "@/lib/config";
import { db } from "@/lib/db.mjs";
import { roomExpiresAt } from "@/lib/room-lifetime.mjs";
import { validProfileId, watchDay, watchingStreak } from "@/lib/social.mjs";
import { friendshipAction } from "./actions";

export const metadata = { title: "Профиль · Together", robots: "noindex, nofollow" };
const personSelect = { id: true, name: true } as const;
const popularFilms = ["tt0133093", "tt0816692", "tt1375666"];
const popularSeries = [["anime:42897", 13], ["anime:54856", 13]] as const;
const profilePath = (id: string) => `/profile/${encodeURIComponent(id)}`;
const timeLabel = (seconds: number) => seconds >= 3600 ? `${Math.floor(seconds / 3600)} ч ${Math.floor(seconds % 3600 / 60)} мин`
  : `${Math.floor(seconds / 60)} мин`;

function FriendAction({ id, action, children }: { id: string; action: "request" | "accept" | "remove"; children: string }) {
  return <form action={friendshipAction}>
    <input type="hidden" name="profile" value={id} />
    <input type="hidden" name="action" value={action} />
    <button className={`button ${action === "remove" ? "secondary" : "primary"}`}>{children}</button>
  </form>;
}

export default async function ProfilePage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ q?: string }>;
}) {
  const [{ id }, viewer, { q }] = await Promise.all([params, currentUser(), searchParams]);
  if (!validProfileId(id)) notFound();
  if (!viewer || viewer.isGuest) redirect(loginHref(profilePath(id)));
  const person = await db.user.findFirst({ where: { id, isGuest: false }, select: { ...personSelect, createdAt: true } });
  if (!person) notFound();
  const own = viewer.id === id;
  const query = typeof q === "string" ? q.trim().slice(0, 40) : "";
  const [days, history, completed, links, ownedRooms, invitations, candidates] = await Promise.all([
    db.watchDay.findMany({ where: { userId: id }, orderBy: { day: "asc" }, select: { day: true, seconds: true } }),
    db.watchProgress.findMany({ where: { userId: id }, orderBy: { updatedAt: "desc" }, take: 30,
      select: { key: true, title: true, kind: true, season: true, episode: true, seconds: true, completedAt: true } }),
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
  const awards = [
    { asset: "hourglass", title: "Первый час", goal: "1 час просмотра", earned: seconds >= 3600 },
    { asset: "gold", title: "Киномарафон", goal: "100 часов просмотра", earned: seconds >= 360000 },
    { asset: "flame", title: "Неделя подряд", goal: "7 дней просмотра подряд", earned: longest >= 7 },
    { asset: "clap", title: "После титров", goal: "10 завершённых фильмов или серий", earned: movies + episodes >= 10 },
    { asset: "series", title: "До финальной серии", goal: "Все серии «Хоримии» или «Хоримии: Кусочек»", earned: popularSeries.some(([key, count]) =>
      new Set(completed.filter((item) => item.seriesKey === key && item.season === 1 && item.episode && item.episode <= count)
        .map((item) => item.episode)).size === count) },
    { asset: "cinema", title: "На большом экране", goal: "Досмотреть «Матрицу», «Интерстеллар» или «Начало»", earned: completed.some((item) => popularFilms.includes(item.key)) },
  ] as const;
  return <>
    <Header user={viewer} identityOrigin={idOrigin} />
    <main className="wrap profile-layout" id="main">
      <header className="profile-header profile-card">
        <Avatar person={person} identityOrigin={idOrigin} />
        <div><h1>{person.name}</h1><p>{person.createdAt ? `В Together с ${new Intl.DateTimeFormat("ru", { dateStyle: "long", timeZone: "Europe/Moscow" }).format(person.createdAt)}` : "Дата регистрации не сохранилась"}</p></div>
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
        <h2>Достижения</h2>
        <ul className="profile-awards">{awards.map((award) => <li key={award.asset} data-earned={award.earned}>
          <AchievementMark name={award.asset} />
          <div><strong>{award.title}</strong><small>{award.goal}</small>{award.earned && <span className="visually-hidden">Получено</span>}</div>
        </li>)}</ul>
      </section>
      {own && invitations.some(({ room }) => active(room)) && <section className="profile-card">
        <h2>Приглашения</h2><ul className="profile-list">{invitations.filter(({ room }) => active(room)).map(({ room }) =>
          <li key={room.id}><span>{room.title}<small>{room.owner.name}</small></span><a className="button primary" href={`/room/${room.id}`}>Войти</a></li>)}</ul>
      </section>}
      <div className="profile-columns">
        <section className="profile-card">
          <h2>История просмотра</h2>
          {history.length ? <ul className="profile-list">{history.map((item) => <li key={item.key}>
            <span>{item.title}<small>{item.episode !== null ? `Сезон ${item.season ?? 1} · Серия ${item.episode} · ` : ""}{item.completedAt ? "Просмотрено" : "В процессе"}</small></span>
            <small>{timeLabel(item.seconds)}</small>
          </li>)}</ul> : <p className="profile-empty">Здесь появятся просмотренные фильмы, серии и видео.</p>}
        </section>
        <div className="profile-side">
          <section className="profile-card"><h2>Активные комнаты</h2>
            {rooms.some(active) || friendsRooms.some(active) ? <ul className="profile-list">
              {rooms.filter(active).map((room) => <li key={room.id}><span>{room.title}</span>
                {(own || relation?.acceptedAt) && !blocked.some((ban) => ban.roomId === room.id) &&
                  <a className="button secondary" href={`/room/${room.id}`}>Войти</a>}</li>)}
              {friendsRooms.filter(active).map((room) => <li key={room.id}><span>{room.title}<small>{room.owner.name}</small></span>
                <a className="button secondary" href={`/room/${room.id}`}>Войти</a></li>)}
            </ul> : <p className="profile-empty">Активных комнат пока нет.</p>}
          </section>
          <section className="profile-card">
            <h2>Друзья <span>{friends.length}</span></h2>
            {own && <form className="profile-search"><input type="search" name="q" defaultValue={query} minLength={2}
              placeholder="Поиск по нику" aria-label="Поиск по нику" /><button className="icon-button" aria-label="Найти"><Icon name="SearchIcon" /></button></form>}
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
