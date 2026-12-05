import { currentUser } from "@/lib/auth";
import { partnerPlayers, searchableTitle, type FilmResult, type PartnerPlayer } from "@/lib/media";
import { partnerEmbedUrl } from "@/lib/partner-embeds.mjs";

type Claim = { rank?: string; mainsnak?: { datavalue?: { value: unknown } } };
type Entity = { labels?: Record<string, { value: string }>; claims?: Record<string, Claim[]> };
type ListedTitle = FilmResult & { imdb?: string };
const wiki = "https://www.wikidata.org/w/api.php";
const headers = { "User-Agent": "PNK Together/1.0 (https://together.pnkgo.ru)" };
const seriesKinds = new Set(["Q5398426", "Q1259759", "Q15416", "Q63952888"]);
const movieKinds = new Set(["Q11424", "Q24869", "Q1261214", "Q202866", "Q959790"]);
const cache = new Map<string, { expiresAt: number; work: Promise<FilmResult[]> }>();
const partnerIds = Object.keys(partnerPlayers) as PartnerPlayer[];

async function json<T>(endpoint: string, search: Record<string, string>, signal: AbortSignal): Promise<T> {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(search).toString();
  const response = await fetch(url, { signal, headers, redirect: "error" });
  if (!response.ok) throw new Error("Film catalog unavailable");
  return response.json();
}

function claims(entity: Entity, property: string) {
  return (entity.claims?.[property] ?? []).filter(({ rank }) => rank !== "deprecated")
    .map(({ mainsnak }) => mainsnak?.datavalue?.value);
}

function yearOf(entity: Entity) {
  const years = [...claims(entity, "P577"), ...claims(entity, "P580")].flatMap((date) => {
    const time = (date as { time?: string } | undefined)?.time;
    return typeof time === "string" && /^\+\d{4}-/.test(time) ? [Number(time.slice(1, 5))] : [];
  });
  return years.length ? Math.min(...years) : undefined;
}

function film(id: string, entity: Entity): ListedTitle | null {
  const kinds = claims(entity, "P31").map((value) => (value as { id?: string } | undefined)?.id);
  const kind = kinds.some((value) => value && seriesKinds.has(value)) ? "series"
    : kinds.some((value) => value && movieKinds.has(value)) ? "movie" : null;
  const original = entity.labels?.en?.value;
  const title = entity.labels?.ru?.value || original;
  if (!kind || !title) return null;
  const image = claims(entity, "P18").find((value): value is string => typeof value === "string" && /\.(jpg|jpeg|png|webp)$/i.test(value));
  const imdb = claims(entity, "P345").find((value): value is string => typeof value === "string" && /^tt\d{5,12}$/.test(value));
  const kp = claims(entity, "P2603").find((value): value is string => typeof value === "string" && /^[1-9]\d{0,10}$/.test(value));
  const players: FilmResult["players"] = {};
  for (const provider of partnerIds) {
    const options = [kp && `together:${provider}:kp:${kp}`, imdb && `together:${provider}:imdb:${imdb}`];
    const source = options.find((value) => value && partnerEmbedUrl(value));
    if (source) players[provider] = source;
  }
  const poster = image ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(image)}?width=156` : undefined;
  return { id, title, year: yearOf(entity), kind, poster, imdb, players };
}

async function enrich(item: ListedTitle, signal: AbortSignal): Promise<FilmResult> {
  const { imdb } = item;
  const title = { ...item };
  if (title.kind === "series" && imdb) {
    const show = await json<{ image?: { medium?: string }; premiered?: string; rating?: { average?: number } }>(
      "https://api.tvmaze.com/lookup/shows", { imdb }, signal,
    ).catch(() => null);
    if (show) {
      if (show.image?.medium?.startsWith("https://static.tvmaze.com/")) title.poster = show.image.medium;
      if (!title.year && /^\d{4}-/.test(show.premiered ?? "")) title.year = Number(show.premiered?.slice(0, 4));
      if (Number.isFinite(show.rating?.average)) title.rating = show.rating?.average;
    }
  }
  return title;
}

async function searchTitles(query: string) {
  const signal = AbortSignal.timeout(4200);
  const search = await json<{ search?: { id: string }[] }>(wiki, {
    action: "wbsearchentities", search: query, language: /[а-яё]/iu.test(query) ? "ru" : "en", uselang: "ru", limit: "14", format: "json",
  }, signal);
  const ids = (search.search ?? []).map(({ id }) => id).filter((id) => /^Q\d+$/.test(id));
  if (!ids.length) return [];
  const { entities } = await json<{ entities: Record<string, Entity> }>(wiki, {
    action: "wbgetentities", ids: ids.join("|"), props: "labels|claims", languages: "ru|en", format: "json",
  }, signal);
  const titles = ids.flatMap((id) => {
    const item = entities[id] && film(id, entities[id]);
    return item ? [item] : [];
  }).slice(0, 8);
  return Promise.all(titles.map((title) => enrich(title, signal)));
}

export async function GET(req: Request) {
  if (!await currentUser()) return new Response(null, { status: 401 });
  const query = new URL(req.url).searchParams.get("q")?.trim().replace(/\s+/gu, " ") ?? "";
  if (!searchableTitle(query)) return Response.json({ titles: [] }, { status: 400 });
  const key = query.toLowerCase();
  const now = Date.now();
  let entry = cache.get(key);
  if (!entry || entry.expiresAt <= now) {
    if (cache.size >= 160) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    entry = { expiresAt: now + 5 * 60_000, work: searchTitles(query) };
    cache.set(key, entry);
  }
  try {
    return Response.json({ titles: await entry.work });
  } catch {
    if (cache.get(key) === entry) cache.delete(key);
    return Response.json({ titles: [] }, { status: 502 });
  }
}
