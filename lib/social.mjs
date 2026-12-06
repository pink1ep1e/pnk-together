export function friendPair(a, b) {
  const [firstId, secondId] = [a, b].sort();
  return { firstId, secondId };
}

export function validProfileId(value) {
  return typeof value === "string" && /^[\w-]{1,80}$/.test(value);
}

export async function mediaInfo(source, title, kind, key) {
  let mediaTitle = typeof title === "string" ? title.trim().slice(0, 180) : "";
  if (!mediaTitle && (source.provider === "rutube" || source.provider === "youtube")) {
    const id = new URL(source.url).pathname.split("/").filter(Boolean).at(-1) ?? "";
    const details = source.provider === "rutube" && /^[a-f0-9]{32}$/i.test(id)
      ? `https://rutube.ru/api/video/${id}/?format=json`
      : source.provider === "youtube" && /^[\w-]{11}$/.test(id)
        ? `https://www.youtube.com/oembed?${new URLSearchParams({ url: `https://www.youtube.com/watch?v=${id}`, format: "json" })}` : null;
    if (details) {
      try {
        const response = await fetch(details, {
          redirect: "error", signal: AbortSignal.timeout(2000),
        });
        if (response.ok) {
          const video = await response.json();
          if (typeof video.title === "string") mediaTitle = video.title.trim().slice(0, 180);
        }
      } catch { /* The player can still be opened when metadata is unavailable. */ }
    }
  }
  const mediaKind = kind === "movie" || kind === "series" ? kind : null;
  const mediaKey = typeof key === "string" && /^(?:tt\d{5,12}|Q\d{1,15})$/.test(key) ? key : null;
  return { mediaTitle: mediaTitle || null, mediaKind, mediaKey };
}

export function roomMediaTitle(room) {
  if (room.mediaTitle) return room.mediaTitle;
  const source = room.source;
  if (source?.provider === "file") {
    try {
      const file = decodeURIComponent(new URL(source.url).pathname.split("/").at(-1) ?? "");
      if (file) return file.replace(/\.(mp4|webm)$/i, "");
    } catch { /* Older rooms may lack a validated source. */ }
  }
  return "Видео без названия";
}

export function watchDescriptor(room) {
  const { source, mediaKey, mediaTitle, mediaKind } = room;
  const title = mediaTitle || room.title || roomMediaTitle(room);
  if (source.provider === "kodik") {
    const url = new URL(source.url);
    const anime = url.searchParams.get("shikimoriID");
    const series = url.pathname.includes("/serial/") || Boolean(anime) || mediaKind === "series";
    if (series) {
      const seriesKey = anime ? `anime:${anime}` : mediaKey || url.origin + url.pathname;
      const season = Number(url.searchParams.get("season") ?? 1);
      const episode = Number(url.searchParams.get("episode") ?? 1);
      return { key: `${seriesKey}:${season}:${episode}`, title, kind: "episode", seriesKey, season, episode };
    }
  }
  const match = title.match(/(?:(\d{1,3})\s*сезон[^\d]*)?(\d{1,4})\s*сери[яию]/iu);
  if (match || mediaKind === "series") {
    const season = match ? Number(match[1] ?? 1) : null;
    const episode = match ? Number(match[2]) : null;
    return { key: mediaKey && episode !== null ? `${mediaKey}:${season}:${episode}` : source.url,
      seriesKey: mediaKey, season, episode, title, kind: "episode" };
  }
  return { key: mediaKind === "movie" && mediaKey ? mediaKey : source.url, title, kind: mediaKind === "movie" ? "movie" : "video" };
}

const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit" });
export const watchDay = (date) => dayFormat.format(date);

export function watchingStreak(days, today) {
  let longest = 0;
  let run = 0;
  let previous = -Infinity;
  for (const day of days) {
    const number = Date.parse(day) / 86400000;
    run = number === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = number;
  }
  return { longest, current: Date.parse(today) / 86400000 - previous <= 1 ? run : 0 };
}

export function addWatchRange(ranges, from, to) {
  const sorted = [...ranges, [from, to]].sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [start, end] of sorted) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged.slice(0, 500);
}

export function watchSeconds(sample, previous, now) {
  if (sample.playing !== true || sample.advertising !== false) return 0;
  const elapsed = (now - previous.at) / 1000;
  const advance = sample.position - previous.position;
  if (elapsed < 2 || elapsed > 9 || !Number.isFinite(advance) || advance < 0.5 || advance > elapsed * 1.65 + 1) return 0;
  return Math.round(Math.min(elapsed, advance));
}

export function finishedWatching(ranges, duration) {
  if (!duration || (ranges.at(-1)?.[1] ?? 0) < duration - Math.min(8, duration * 0.06)) return false;
  const coverage = ranges.reduce((total, [start, end]) => total + Math.max(0, Math.min(end, duration) - start), 0);
  return coverage + Math.min(1, duration * 0.01) >= duration * 0.7;
}
