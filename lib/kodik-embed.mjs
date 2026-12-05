import { parseSource } from "./media-source.mjs";

const cache = new Map();
const titles = new Map();
const catalogs = new Map();
let bootstrap;

async function lookupTitle(url, signal) {
  const anime = url.searchParams.get("shikimoriID");
  const token = process.env.KODIK_API_TOKEN;
  const types = "anime-serial,anime";
  let response;
  if (token) {
    response = await fetch("https://kodik-api.com/search", {
      method: "POST", body: new URLSearchParams({ token, types, shikimori_id: anime }), redirect: "error", signal,
    });
  } else {
    // Use the public embed loader's application ID. Kodik can rotate it.
    bootstrap ??= fetch("https://kodik-add.com/add-players.min.js?v=2", {
      redirect: "error", signal: AbortSignal.timeout(3500),
    }).then(async (result) => {
      if (!result.ok) throw new Error("Kodik loader unavailable");
      const script = await result.text();
      const id = script.match(/\.token="([a-f0-9]{32})"/)?.[1];
      if (!id) throw new Error("Kodik loader has no application ID");
      return id;
    }).catch((error) => { bootstrap = undefined; throw error; });
    const wrapper = new URL("/find-player", url.origin);
    wrapper.search = new URLSearchParams({ shikimoriID: anime, types }).toString();
    const query = new URLSearchParams({
      token: await bootstrap, url: wrapper.href, shikimoriID: anime, types, title: "Kodik", hasPlayer: "false",
    });
    response = await fetch(`https://v1.kod-api.com/get-player?${query}`, {
      headers: { Referer: "https://kodikplayer.com/", Origin: "https://kodikplayer.com" }, redirect: "error", signal,
    });
  }
  if (!response.ok) {
    if (!token && response.status === 401) bootstrap = undefined;
    return null;
  }
  const { allowed, link, results } = await response.json();
  const raw = token ? results?.[0]?.link : allowed === 1 ? link : null;
  const candidate = typeof raw === "string" ? parseSource(raw.startsWith("//") ? `https:${raw}` : raw) : null;
  return candidate?.provider === "kodik" && new URL(candidate.url).pathname !== "/find-player" ? candidate.url : null;
}

/**
 * @template T
 * @param {Map<string, { work: Promise<T | null>, until: number }>} map
 * @param {string} key
 * @param {() => Promise<T | null>} get
 */
function cached(map, key, get) {
  const previous = map.get(key);
  if (previous?.until > Date.now()) return previous.work;
  if (map.size >= 300) map.delete(map.keys().next().value);
  const work = get().catch(() => null);
  map.set(key, { work, until: Date.now() + 5 * 60_000 });
  void work.then((value) => { if (!value && map.get(key)?.work === work) map.delete(key); });
  return work;
}

/** @param {URL} url @param {AbortSignal} signal */
async function findEmbed(url, signal) {
  const dub = url.searchParams.get("translation");
  const params = new URLSearchParams();
  for (const key of ["season", "episode"]) {
    const number = url.searchParams.get(key);
    if (number) params.set(key, number);
  }
  if (url.pathname === "/find-player") {
    const base = await cached(titles, url.searchParams.get("shikimoriID"),
      () => lookupTitle(url, AbortSignal.timeout(6500)));
    if (!base) return null;
    url = new URL(base);
  }

  const selection = params.size ? "?" + params : "";
  if (!dub) return url.origin + url.pathname + selection;
  const response = await fetch(new URL(url.pathname, url.origin), { redirect: "error", signal });
  if (!response.ok) return null;
  const html = await response.text();
  const ownDub = html.match(/\bvar\s+translationId\s*=\s*(\d+)\s*;/)?.[1];
  if (ownDub === dub) return url.origin + url.pathname + selection;
  for (const option of html.matchAll(/<option\s+[^>]*\bdata-media-id="[^"]+"[^>]*>/gi)) {
    const fields = Object.fromEntries([...option[0].matchAll(/\b(data-[\w-]+)="([^"]*)"/g)].map((field) => [field[1], field[2]]));
    if (fields["data-id"] !== dub) continue;
    const id = fields["data-media-id"];
    const hash = fields["data-media-hash"];
    const type = fields["data-media-type"];
    if (!/^(serial|seria|video)$/.test(type) || !/^[1-9]\d{0,10}$/.test(id) || !/^[a-f\d]{20,64}$/i.test(hash)) continue;
    return `https://kodikplayer.com/${type}/${id}/${hash}/720p` + selection;
  }
  return null;
}

/** @param {string} source */
export async function resolveKodikEmbed(source) {
  const parsed = parseSource(source);
  if (parsed?.provider !== "kodik") return null;
  const url = new URL(parsed.url);
  if (url.pathname !== "/find-player" && !url.searchParams.has("translation")) return parsed.url;
  return cached(cache, parsed.url, () => findEmbed(url, AbortSignal.timeout(8500)));
}

/** @param {string} html @param {URL} url */
export function readKodikCatalog(html, url) {
  const read = (box) => {
    const select = html.match(new RegExp('<div class="(?:serial|movie)-' + box + '-box"[^>]*>\\s*<select[^>]*>([\\s\\S]*?)</select>', "i"))?.[1] ?? "";
    return Array.from(select.matchAll(/<option\b([^>]*)>([^<]*)<\/option>/gi)).flatMap(([, attrs, label]) => {
      const value = attrs.match(/\bvalue="(\d{1,7})"/)?.[1];
      if (value === undefined) return [];
      return [{ id: Number(value), name: label.trim().replace(/&(?:amp|quot|apos|lt|gt|#39);/g, (entity) => (
        { "&amp;": "&", "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">", "&#39;": "'" }[entity]
      )).slice(0, 100), selected: /\bselected(?:\s|=|$)/.test(attrs) }];
    });
  };
  const seasons = read("seasons");
  const episodes = read("series");
  const translations = read("translations");
  const translation = Number(html.match(/\bvar\s+translationId\s*=\s*(\d+)\s*;/)?.[1]) || translations.find((item) => item.selected)?.id;
  const pick = (options, key) => {
    const explicit = url.searchParams.get(key);
    return (explicit !== null && options.find((item) => item.id === Number(explicit)) || options.find((item) => item.selected) || options[0])?.id;
  };
  return { seasons, episodes, translations, season: pick(seasons, "season"), episode: pick(episodes, "episode"), translation };
}

/** @param {string} source @returns {Promise<ReturnType<typeof readKodikCatalog> | null>} */
export async function getKodikCatalog(source) {
  const embed = await resolveKodikEmbed(source);
  if (!embed) return null;
  return cached(catalogs, embed, async () => {
    const response = await fetch(embed, { redirect: "error", signal: AbortSignal.timeout(4500) });
    if (!response.ok) return null;
    return readKodikCatalog(await response.text(), new URL(embed));
  });
}
