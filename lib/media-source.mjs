/** @param {string} value */
export function partnerSource(value) {
  return /^together:(turbo|alloha|vibix):(imdb:tt\d{5,12}|kp:[1-9]\d{0,10})$/.exec(value);
}

/**
 * @param {string} value
 * @returns {import("./media").Source | null}
 */
export function parseSource(value) {
  if (value.length > 2048) return null;
  const partner = partnerSource(value);
  if (partner) return { provider: /** @type {import("./media").PartnerPlayer} */ (partner[1]), url: value };
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "kodikplayer.com") {
    const embed = new URL("https://kodikplayer.com");
    embed.pathname = url.pathname;
    if (embed.pathname === "/find-player") {
      const animeId = url.searchParams.get("shikimoriID");
      if (!animeId || !/^[1-9]\d{0,8}$/.test(animeId)) return null;
      embed.searchParams.set("shikimoriID", animeId);
      embed.searchParams.set("types", "anime-serial,anime");
    } else if (!/^\/(?:serial|seria|video)\/[1-9]\d{0,10}\/[a-f0-9]{20,64}(?:\/\d{3,4}p)?\/?$/i.test(embed.pathname)) {
      return null;
    }
    for (const key of ["season", "episode", "translation"]) {
      const number = url.searchParams.get(key);
      const valid = key === "translation" ? /^[1-9]\d{0,6}$/ : /^\d{1,5}$/;
      if (number && valid.test(number)) embed.searchParams.set(key, number);
    }
    return { provider: "kodik", url: embed.href };
  }

  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be" || host === "youtube-nocookie.com") {
    const id = host === "youtu.be" ? parts[0] : parts[0] === "watch" ? url.searchParams.get("v")
      : ["embed", "shorts", "live"].includes(parts[0]) ? parts[1] : null;
    return id && /^[\w-]{11}$/.test(id) ? { provider: "youtube", url: `https://www.youtube.com/embed/${id}` } : null;
  }
  if (host === "rutube.ru") {
    const id = url.pathname.match(/^\/(?:video|shorts|play\/embed)\/([a-f0-9]{32})\/?$/i)?.[1];
    if (!id) return null;
    const embed = new URL(`https://rutube.ru/play/embed/${id}`);
    const key = url.searchParams.get("p");
    if (key && /^[\w-]+$/.test(key)) embed.searchParams.set("p", key);
    return { provider: "rutube", url: embed.href };
  }
  if (["vk.com", "m.vk.com", "vk.ru", "m.vk.ru", "vkvideo.ru"].includes(host)) {
    const match = url.pathname.match(/(?:^|\/)video(-?\d+)_(\d+)\/?$/)
      ?? url.searchParams.get("z")?.match(/^video(-?\d+)_(\d+)(?:\/|$)/);
    const exported = url.pathname === "/video_ext.php";
    const owner = exported ? url.searchParams.get("oid") : match?.[1];
    const id = exported ? url.searchParams.get("id") : match?.[2];
    if (!owner || !id || !/^-?\d+$/.test(owner) || !/^\d+$/.test(id)) return null;
    const embed = new URL("https://vkvideo.ru/video_ext.php");
    embed.search = new URLSearchParams({ oid: owner, id, js_api: "1" }).toString();
    const hash = url.searchParams.get("hash");
    if (exported && hash && /^[\w-]+$/.test(hash)) embed.searchParams.set("hash", hash);
    return { provider: "vk", url: embed.href };
  }
  const peerId = url.pathname.match(/^\/(?:videos\/(?:watch|embed)|w)\/([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}|[A-Za-z0-9]{22})\/?$/i)?.[1];
  if (peerId && !url.port && /^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+(?:[a-z]{2,}|xn--[a-z\d-]+)$/i.test(url.hostname)
    && !/\.(?:localhost|local|internal|test|invalid)$/.test(url.hostname)) {
    return { provider: "peertube", url: `${url.origin}/videos/embed/${peerId}` };
  }
  if (/\.(mp4|webm)$/i.test(url.pathname)) {
    url.hash = "";
    return { provider: "file", url: url.href };
  }
  return null;
}

/** @param {string} before @param {string} after */
export function sameKodikTitle(before, after) {
  const first = new URL(before);
  const next = new URL(after);
  return first.origin === next.origin && first.pathname === next.pathname
    && first.searchParams.get("shikimoriID") === next.searchParams.get("shikimoriID");
}

/** @param {string} before @param {string} after */
export function sameKodikEpisode(before, after) {
  const first = new URL(before);
  const next = new URL(after);
  return ["season", "episode"].every((key) => (first.searchParams.get(key) || "1") === (next.searchParams.get(key) || "1"));
}

/** @param {string} base @param {{season?: number, episode?: number, translation?: {id?: number}}} value */
export function kodikSelection(base, value) {
  const url = new URL(base);
  for (const [key, number] of [["season", value?.season], ["episode", value?.episode], ["translation", value?.translation?.id]]) {
    if (Number.isSafeInteger(number) && number >= (key === "translation" ? 1 : 0)) url.searchParams.set(key, String(number));
  }
  return parseSource(url.href);
}
