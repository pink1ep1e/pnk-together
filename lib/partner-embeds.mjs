import { partnerSource } from "./media-source.mjs";

/** @param {string} source */
export function partnerEmbedUrl(source) {
  const parsed = partnerSource(source);
  if (!parsed) return null;
  const [, provider, key] = parsed;
  const [type, id] = key.split(":");
  const template = process.env[`${provider.toUpperCase()}_EMBED_TEMPLATE`];
  if (!template || !template.includes(`{${type}}`)) return null;
  try {
    const url = new URL(template.replaceAll(`{${type}}`, id));
    if (url.protocol !== "https:" || url.username || url.password || url.href.includes("%7B") || url.href.includes("{")) return null;
    return url;
  } catch {
    return null;
  }
}
