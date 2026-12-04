import { currentUser } from "@/lib/auth";
import { parseSource, type MediaResult, type Source } from "@/lib/media";

type Video = { url: string; title: string; duration?: number };
type Catalog = { provider: Source["provider"]; load: () => Promise<Video[]> };
const limit = 8;

async function request<T>(url: URL, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: "error", ...init });
  if (!response.ok) throw new Error("Video catalog unavailable");
  return response.json();
}

async function rutube(query: string) {
  const url = new URL("https://rutube.ru/api/search/video/");
  url.search = new URLSearchParams({ query, format: "json" }).toString();
  const { results } = await request<{ results: (Video & {
    embed_url?: string; is_hidden?: boolean; is_deleted?: boolean; is_paid?: boolean;
    is_locked?: boolean; is_adult?: boolean; is_livestream?: boolean;
  })[] }>(url);
  return results.filter((item) => item.embed_url && !item.is_hidden && !item.is_deleted
    && !item.is_paid && !item.is_locked && !item.is_adult && !item.is_livestream)
    .map((item) => ({ url: item.embed_url!, title: item.title, duration: item.duration }));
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

export async function GET(req: Request) {
  if (!await currentUser()) return Response.json({ error: "Войдите через PNK ID." }, { status: 401 });
  const query = new URL(req.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 120) {
    return Response.json({ error: "Введите название от 2 до 120 символов." }, { status: 400 });
  }

  const catalogs: Catalog[] = [
    { provider: "rutube", load: () => rutube(query) },
    { provider: "kodik", load: () => kodik(query) },
  ];
  const { YOUTUBE_DATA_API_KEY, VK_VIDEO_SEARCH_TOKEN } = process.env;
  if (YOUTUBE_DATA_API_KEY) catalogs.push({ provider: "youtube", load: () => youtube(query, YOUTUBE_DATA_API_KEY) });
  if (VK_VIDEO_SEARCH_TOKEN) catalogs.push({ provider: "vk", load: () => vk(query, VK_VIDEO_SEARCH_TOKEN) });
  const settled = await Promise.allSettled(catalogs.map(({ load }) => load()));
  const unavailable: Source["provider"][] = [];
  const results: MediaResult[] = [];
  const seen = new Set<string>();

  for (const [i, batch] of settled.entries()) {
    const { provider } = catalogs[i];
    if (batch.status === "rejected") {
      unavailable.push(provider);
      continue;
    }
    let added = 0;
    for (const video of batch.value) {
      const source = typeof video.url === "string" ? parseSource(video.url) : null;
      if (source?.provider !== provider || typeof video.title !== "string" || !video.title.trim() || seen.has(source.url)) continue;
      seen.add(source.url);
      results.push({ source, title: video.title.trim().slice(0, 240), duration: video.duration });
      if (++added === limit) break;
    }
  }

  if (unavailable.length === catalogs.length) {
    return Response.json({ error: "Поиск временно недоступен. Можно вставить ссылку на видео." }, { status: 502 });
  }
  return Response.json({ results, unavailable, catalogs: catalogs.map(({ provider }) => provider) });
}
