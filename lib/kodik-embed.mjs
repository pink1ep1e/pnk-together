import { parseSource } from "./media-source.mjs";

const cache = new Map();

/** @param {URL} url @param {AbortSignal} signal */
async function findEmbed(url, signal) {
  const anime = url.searchParams.get("shikimoriID");
  const dub = url.searchParams.get("translation");
  const params = new URLSearchParams();
  for (const key of ["season", "episode"]) {
    const number = url.searchParams.get(key);
    if (number) params.set(key, number);
  }
  if (anime) {
    const token = process.env.KODIK_API_TOKEN;
    const endpoint = new URL(token ? "https://kodik-api.com/search" : "https://v1.kood-api.com/get-player");
    const query = new URLSearchParams({ types: "anime-serial,anime" });
    if (token) {
      query.set("token", token);
      query.set("shikimori_id", anime);
      query.set("translation_id", dub);
    }
    else {
      query.set("shikimoriID", anime);
      query.set("translationID", dub);
      query.set("prioritizeTranslations", dub);
      endpoint.search = query.toString();
    }
    const response = await fetch(endpoint, { redirect: "error", signal,
      ...(token ? { method: "POST", body: query } : { headers: { Referer: "https://kodikplayer.com/" } }),
    });
    if (!response.ok) return null;
    const { link, results } = await response.json();
    const player = results?.find((item) => String(item.translation?.id) === dub)?.link ?? link;
    const candidate = typeof player === "string" ? parseSource(player.startsWith("//") ? `https:${player}` : player) : null;
    if (candidate?.provider !== "kodik") return null;
    const resolved = new URL(candidate.url);
    if (resolved.pathname === "/find-player") return null;
    resolved.search = params.toString();
    return resolved.href;
  }

  const response = await fetch(new URL(url.pathname, url.origin), { redirect: "error", signal });
  if (!response.ok) return null;
  const html = await response.text();
  const ownDub = html.match(/\bvar\s+translationId\s*=\s*(\d+)\s*;/)?.[1];
  if (ownDub === dub) return url.origin + url.pathname + (params.size ? "?" + params : "");
  for (const option of html.matchAll(/<option\s+[^>]*\bdata-media-id="[^"]+"[^>]*>/gi)) {
    const fields = Object.fromEntries([...option[0].matchAll(/\b(data-[\w-]+)="([^"]*)"/g)].map((field) => [field[1], field[2]]));
    if (fields["data-id"] !== dub) continue;
    const id = fields["data-media-id"];
    const hash = fields["data-media-hash"];
    const type = fields["data-media-type"];
    if (!/^(serial|seria|video)$/.test(type) || !/^[1-9]\d{0,10}$/.test(id) || !/^[a-f\d]{20,64}$/i.test(hash)) continue;
    return `https://kodikplayer.com/${type}/${id}/${hash}/720p` + (params.size ? "?" + params : "");
  }
  return null;
}

/** @param {string} source */
export async function resolveKodikEmbed(source) {
  const parsed = parseSource(source);
  if (parsed?.provider !== "kodik") return null;
  const url = new URL(parsed.url);
  if (!url.searchParams.has("translation")) return parsed.url;
  const previous = cache.get(parsed.url);
  if (previous?.until > Date.now()) return previous.work;
  if (cache.size >= 300) cache.delete(cache.keys().next().value);
  const work = findEmbed(url, AbortSignal.timeout(4500)).catch(() => null);
  cache.set(parsed.url, { work, until: Date.now() + 5 * 60_000 });
  const actual = await work;
  if (!actual) cache.delete(parsed.url);
  return actual;
}
