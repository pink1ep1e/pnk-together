import { currentUser } from "@/lib/auth";
import { getKodikCatalog, resolveKodikEmbed } from "@/lib/kodik-embed.mjs";

export async function GET(req: Request) {
  if (!await currentUser()) return new Response(null, { status: 401 });
  const source = new URL(req.url).searchParams.get("source") ?? "";
  const url = await resolveKodikEmbed(source);
  if (!url) return new Response(null, { status: 404 });
  return Response.json({ url, catalog: await getKodikCatalog(source) });
}
