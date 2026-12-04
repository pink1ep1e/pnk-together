export type Source = {
  provider: "youtube" | "rutube" | "vk" | "kodik" | "peertube" | "file";
  url: string;
};

export const providers = { youtube: "YouTube", rutube: "RUTUBE", vk: "VK Видео", kodik: "Kodik", peertube: "PeerTube", file: "MP4 / WebM" };
export const mediaCatalogs = { ...providers, commons: "Wikimedia Commons", archive: "Internet Archive" };
export type CatalogId = Exclude<keyof typeof mediaCatalogs, "file">;
export type MediaResult = { source: Source; catalog: CatalogId; title: string; duration?: number };
export const searchableTitle = (query: string) => query.length <= 120 && (query.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 3;

export { parseSource } from "./media-source.mjs";
