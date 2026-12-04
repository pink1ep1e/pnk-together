export type Source = {
  provider: "youtube" | "rutube" | "vk" | "kodik" | "file";
  url: string;
};

export const providers = { youtube: "YouTube", rutube: "RUTUBE", vk: "VK Видео", kodik: "Kodik", file: "MP4 / WebM" };
export type MediaResult = { source: Source; title: string; duration?: number };

export { parseSource } from "./media-source.mjs";
