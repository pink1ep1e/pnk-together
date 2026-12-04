import { currentUser } from "@/lib/auth";
import { parseSource, searchableTitle, type CatalogId, type MediaResult, type Source } from "@/lib/media";

type Video = { url: string; title: string; duration?: number; thumbnail?: string };
type Catalog = { id: CatalogId; provider: Source["provider"]; load: () => Promise<Video[]> };
const limit = 8;
const cacheAge = 90_000;
const cache = new Map<string, { expiresAt: number; work: Promise<MediaResult[]> }>();

async function request<T>(url: URL, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: "error", ...init });
  if (!response.ok) throw new Error("Video catalog unavailable");
  return response.json();
}

async function rutube(query: string) {
  const url = new URL("https://rutube.ru/api/search/video/");
  url.search = new URLSearchParams({ query, format: "json" }).toString();
  const { results } = await request<{ results: (Video & {
    embed_url?: string; thumbnail_url?: string; is_hidden?: boolean; is_deleted?: boolean; is_paid?: boolean;
    is_locked?: boolean; is_adult?: boolean; is_livestream?: boolean;
  })[] }>(url);
  return results.filter((item) => item.embed_url && !item.is_hidden && !item.is_deleted
    && !item.is_paid && !item.is_locked && !item.is_adult && !item.is_livestream)
    .map((item) => ({
      url: item.embed_url!, title: item.title, duration: item.duration,
      thumbnail: typeof item.thumbnail_url === "string" && item.thumbnail_url.startsWith("https://pic.rtbcdn.ru/video/")
        ? item.thumbnail_url : undefined,
    }));
}

async function youtube(query: string, key: string) {
  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.search = new URLSearchParams({
    q: query, key, part: "snippet", type: "video", videoEmbeddable: "true",
    maxResults: String(limit), safeSearch: "moderate", relevanceLanguage: "ru",
  }).toString();
  const { items } = await request<{ items: { id: { videoId: string }; snippet: { title: string } }[] }>(url);
  return items.map(({ id, snippet }) => ({ url: `https://www.youtube.com/watch?v=${id.videoId}`, title: snippet.title }));
}

async function vk(query: string, token: string) {
  const url = new URL("https://api.vk.com/method/video.search");
  const body = new URLSearchParams({
    q: query, v: "5.199", access_token: token, filters: "vk", sort: "2", count: String(limit), adult: "0",
  });
  const result = await request<{ response?: { items: { id: number; owner_id: number; title: string; duration?: number; can_embed?: number }[] } }>(
    url, { method: "POST", body },
  );
  if (!result.response) throw new Error("VK Video search unavailable");
  return result.response.items.filter((item) => item.can_embed !== 0)
    .map((item) => ({ url: `https://vkvideo.ru/video${item.owner_id}_${item.id}`, title: item.title, duration: item.duration }));
}

async function kodik(query: string) {
  const token = process.env.KODIK_API_TOKEN;
  if (token) {
    try {
      const url = new URL("https://kodik-api.com/search");
      const { results } = await request<{ results: { link: string; title: string; translation?: { title?: string } }[] }>(url, {
        method: "POST",
        body: new URLSearchParams({ token, title: query, limit: String(limit) }),
      });
      if (results.length) return results.map(({ link, title, translation }) => ({
        url: link.startsWith("//") ? `https:${link}` : link,
        title: translation?.title ? `${title} · ${translation.title}` : title,
      }));
    } catch { /* The public anime index is still available when the catalog API is down. */ }
  }
  const url = new URL("https://shikimori.io/api/animes");
  url.search = new URLSearchParams({ search: query, limit: String(limit) }).toString();
  const items = await request<{ id: number; russian: string; name: string }[]>(url, { headers: { Accept: "application/json" } });
  return items.filter(({ id }) => Number.isSafeInteger(id) && id > 0).map(({ id, russian, name }) => ({
    url: `https://kodikplayer.com/find-player?shikimoriID=${id}&types=anime-serial,anime`,
    title: russian || name,
  }));
}

async function peertube(query: string) {
  const url = new URL("https://sepiasearch.org/api/v1/search/videos");
  url.search = new URLSearchParams({ search: query, count: String(limit), nsfw: "false", isLive: "false" }).toString();
  const { data } = await request<{ data: (Video & {
    name: string; nsfw: boolean; isLive: boolean; privacy: { id: number };
  })[] }>(url);
  return data.filter((video) => !video.nsfw && !video.isLive && video.privacy?.id === 1)
    .map(({ url, name, duration }) => ({ url, title: name, duration }));
}

async function commons(query: string) {
  const title = query.replace(/[^\p{L}\p{M}\p{N}\s-]/gu, " ").trim();
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query", generator: "search", gsrnamespace: "6", gsrlimit: String(limit * 2),
    gsrsearch: `${title} filetype:video`, prop: "imageinfo", iiprop: "url|mime", formatversion: "2", format: "json",
  }).toString();
  const data = await request<{ query?: { pages: { index: number; title: string; imageinfo?: { url: string; mime: string }[] }[] }; error?: unknown }>(
    url, { headers: { "User-Agent": "PNK Together/1.0 (https://together.pnkgo.ru)" } },
  );
  if (data.error) throw new Error("Wikimedia Commons search unavailable");
  return (data.query?.pages ?? []).sort((a, b) => a.index - b.index).flatMap(({ title: name, imageinfo }) => {
    const file = imageinfo?.[0];
    if (!file || !/^video\/(?:webm|mp4)$/.test(file.mime)
      || !file.url.startsWith("https://upload.wikimedia.org/wikipedia/commons/")) return [];
    return [{ url: file.url.split("?")[0], title: name.replace(/^File:|\.(?:webm|mp4)$/gi, "") }];
  });
}

async function archive(query: string) {
  const words = query.match(/[\p{L}\p{M}\p{N}]+/gu);
  if (!words?.length) return [];
  const title = words.length === 1 ? `${words[0]}*` : `"${words.join(" ")}"`;
  const url = new URL("https://archive.org/advancedsearch.php");
  url.search = new URLSearchParams([
    ["q", `mediatype:movies AND title:${title}`], ["fl[]", "identifier"], ["fl[]", "title"], ["rows", "5"], ["output", "json"],
  ]).toString();
  const signal = AbortSignal.timeout(4500);
  const { response } = await request<{ response: { docs: { identifier: string; title: string }[] } }>(url, { signal });
  const items = await Promise.allSettled(response.docs.filter(({ identifier }) => /^[\w.-]{1,150}$/.test(identifier) && /[\w-]/.test(identifier)).map(async (item) => {
    const metadata = await request<{
      is_dark?: boolean;
      metadata?: { "access-restricted-item"?: string | boolean };
      files?: { name: string; private?: string | boolean }[];
    }>(new URL(`https://archive.org/metadata/${item.identifier}`), { signal });
    const restricted = metadata.metadata?.["access-restricted-item"];
    if (metadata.is_dark || restricted === true || restricted === "true") return null;
    const file = metadata.files?.find(({ name, private: restrictedFile }) => (
      restrictedFile !== true && restrictedFile !== "true" && typeof name === "string" && /\.(mp4|webm)$/i.test(name)
      && name.split("/").every((part) => part && part !== "." && part !== "..")
    ));
    if (!file) return null;
    const path = file.name.split("/").map(encodeURIComponent).join("/");
    return { title: item.title, url: `https://archive.org/download/${item.identifier}/${path}` };
  }));
  if (items.length && items.every((item) => item.status === "rejected")) throw new Error("Internet Archive unavailable");
  return items.flatMap((item) => item.status === "fulfilled" && item.value ? [item.value] : []);
}

function searchCatalog(catalog: Catalog, query: string) {
  const key = `${catalog.id}:${query.toLowerCase()}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && (cached.expiresAt > now)) return cached.work;
  cache.delete(key);
  if (cache.size >= 300) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  const work = catalog.load().then((items) => {
    const results: MediaResult[] = [];
    const seen = new Set<string>();
    for (const video of items) {
      const source = typeof video.url === "string" ? parseSource(video.url) : null;
      if (source?.provider !== catalog.provider || typeof video.title !== "string" || !video.title.trim() || seen.has(source.url)) continue;
      seen.add(source.url);
      results.push({ catalog: catalog.id, source, title: video.title.trim().slice(0, 240), duration: video.duration, thumbnail: video.thumbnail });
      if (results.length === limit) break;
    }
    return results;
  });
  const entry = { work, expiresAt: now + cacheAge };
  cache.set(key, entry);
  void work.catch(() => { if (cache.get(key) === entry) cache.delete(key); });
  return work;
}

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Откройте комнату или войдите через PNK ID." }, { status: 401 });
  const query = new URL(req.url).searchParams.get("q")?.trim().replace(/\s+/gu, " ") ?? "";
  if (!searchableTitle(query)) {
    return Response.json({ error: "Введите от 3 букв или цифр. Название может содержать до 120 символов." }, { status: 400 });
  }

  const catalogs: Catalog[] = [
    { id: "rutube", provider: "rutube", load: () => rutube(query) },
    { id: "kodik", provider: "kodik", load: () => kodik(query) },
    { id: "peertube", provider: "peertube", load: () => peertube(query) },
    { id: "commons", provider: "file", load: () => commons(query) },
    { id: "archive", provider: "file", load: () => archive(query) },
  ];
  const { YOUTUBE_DATA_API_KEY, VK_VIDEO_SEARCH_TOKEN } = process.env;
  if (YOUTUBE_DATA_API_KEY) catalogs.push({ id: "youtube", provider: "youtube", load: () => youtube(query, YOUTUBE_DATA_API_KEY) });
  if (VK_VIDEO_SEARCH_TOKEN) catalogs.push({ id: "vk", provider: "vk", load: () => vk(query, VK_VIDEO_SEARCH_TOKEN) });
  const settled = await Promise.allSettled(catalogs.map((catalog) => searchCatalog(catalog, query)));
  const unavailable = catalogs.filter((_, index) => settled[index].status === "rejected").map(({ id }) => id);
  const batches = settled.flatMap((batch) => batch.status === "fulfilled" ? [batch.value] : []);
  const results = Array.from({ length: limit }, (_, index) => batches.flatMap((batch) => batch[index] ? [batch[index]] : [])).flat();

  if (unavailable.length === catalogs.length) {
    return Response.json({ error: "Поиск временно недоступен. Можно вставить ссылку на видео." }, { status: 502 });
  }
  return Response.json({ results, unavailable, catalogs: catalogs.map(({ id }) => id) });
}
