import { currentUser } from "@/lib/auth";
import { getKodikCatalog, resolveKodikEmbed } from "@/lib/kodik-embed.mjs";
import { parseSource } from "@/lib/media";

export async function GET(req: Request) {
  if (!await currentUser()) return new Response(null, { status: 401 });
  const params = new URL(req.url).searchParams;
  const source = params.get("source") ?? "";
  if (params.get("mode") === "history") {
    const parsed = parseSource(source);
    if (parsed?.provider !== "kodik") return new Response(null, { status: 404 });
    const fallback = new URL(parsed.url);
    const hasTranslation = fallback.searchParams.has("translation");
    fallback.searchParams.delete("translation");
    const url = await resolveKodikEmbed(parsed.url)
      ?? (hasTranslation ? await resolveKodikEmbed(fallback.href) : null);
    return url ? Response.json({ url }) : new Response(null, { status: 404 });
  }
  const url = await resolveKodikEmbed(source);
  if (!url) return new Response(null, { status: 404 });
  return Response.json({ url, catalog: await getKodikCatalog(source) });
}
