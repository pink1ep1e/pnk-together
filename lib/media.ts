export type Source = {
  provider: "youtube" | "rutube" | "vk" | "kodik" | "peertube" | "file" | PartnerPlayer;
  url: string;
};

export const partnerPlayers = { turbo: "Turbo", alloha: "AllohaTV", vibix: "Vibix" } as const;
export type PartnerPlayer = keyof typeof partnerPlayers;
export const providers = { youtube: "YouTube", rutube: "RUTUBE", vk: "VK Видео", kodik: "Kodik", peertube: "PeerTube", file: "MP4 / WebM", ...partnerPlayers };
export const mediaCatalogs = { ...providers, commons: "Wikimedia Commons", archive: "Internet Archive" };
export type CatalogId = Exclude<keyof typeof mediaCatalogs, "file">;
export type MediaResult = { source: Source; catalog: CatalogId; title: string; duration?: number; thumbnail?: string };
export type FilmResult = {
  id: string;
  imdb?: string;
  title: string;
  year?: number;
  kind: "movie" | "series";
  poster?: string;
  rating?: number;
  players: Partial<Record<PartnerPlayer, string>>;
};
export const searchableTitle = (query: string) => query.length <= 120 && (query.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 3;

export { parseSource } from "./media-source.mjs";
