import { createHash } from "node:crypto";
import { viewingAchievements } from "@/lib/achievements";
import { db } from "@/lib/db.mjs";
import { parseSource } from "@/lib/media";
import { watchDay, watchingStreak } from "@/lib/social.mjs";
import type { HistoryItem } from "./history";

const timeLabel = (seconds: number) => seconds >= 3600 ? `${Math.floor(seconds / 3600)} ч ${Math.floor(seconds % 3600 / 60)} мин`
  : seconds >= 60 || seconds === 0 ? `${Math.floor(seconds / 60)} мин` : `${seconds} с`;

function historySource(item: { key: string; sourceUrl: string | null }, own: boolean) {
  const anime = item.key.match(/^anime:(\d+):(\d+):(\d+)$/);
  const legacy = anime ? `https://kodikplayer.com/find-player?shikimoriID=${anime[1]}&season=${anime[2]}&episode=${anime[3]}` : item.key;
  const source = (item.sourceUrl ? parseSource(item.sourceUrl) : null) ?? parseSource(legacy);
  if (!source || own) return source;
  if (source.provider === "file" || source.provider === "peertube") return null;
  if (source.provider === "rutube" && new URL(source.url).searchParams.has("p")) return null;
  if (source.provider === "vk" && new URL(source.url).searchParams.has("hash")) return null;
  return source;
}

export async function profileViewing(userId: string, own: boolean) {
  const [days, history, completed] = await Promise.all([
    db.watchDay.findMany({ where: { userId }, orderBy: { day: "asc" }, select: { day: true, seconds: true } }),
    db.watchProgress.findMany({ where: { userId }, orderBy: { updatedAt: "desc" }, take: 30,
      select: { key: true, title: true, sourceUrl: true, season: true, episode: true, seconds: true, completedAt: true } }),
    db.watchProgress.findMany({ where: { userId, completedAt: { not: null } },
      select: { key: true, kind: true, seriesKey: true, season: true, episode: true } }),
  ]);
  const seconds = days.reduce((total, day) => total + day.seconds, 0);
  const { current, longest } = watchingStreak(days.map(({ day }) => day), watchDay(new Date()));
  const counts = (kind: string) => completed.filter((item) => item.kind === kind).length;
  const awards = viewingAchievements(seconds, longest, completed).sort((a, b) => Number(b.earned) - Number(a.earned));
  const historyItems: HistoryItem[] = history.map((item) => ({
    key: createHash("sha256").update(item.key).digest("base64url"),
    title: /^https?:\/\//i.test(item.title) ? "Видео без названия" : item.title,
    source: historySource(item, own),
    details: [
      ...(item.episode !== null ? [`Сезон ${item.season ?? 1}`, `Серия ${item.episode}`] : []),
      item.completedAt ? "Просмотрено" : "В процессе",
      timeLabel(item.seconds),
    ].join(" · "),
  }));
  return { time: timeLabel(seconds), movies: counts("movie"), episodes: counts("episode"), videos: counts("video"),
    current, longest, awards, historyItems };
}
