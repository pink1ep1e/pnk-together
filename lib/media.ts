export type Source = {
  provider: "youtube" | "rutube" | "vk" | "file";
  url: string;
};

export const providers = { youtube: "YouTube", rutube: "RUTUBE", vk: "VK Видео", file: "MP4 / WebM" };

export function parseSource(value: string): Source | null {
  if (value.length > 2048) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);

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
  if (/\.(mp4|webm)$/i.test(url.pathname)) {
    url.hash = "";
    return { provider: "file", url: url.href };
  }
  return null;
}
