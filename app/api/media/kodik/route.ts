import { currentUser } from "@/lib/auth";
import { resolveKodikEmbed } from "@/lib/kodik-embed.mjs";

export async function GET(req: Request) {
  if (!await currentUser()) return new Response(null, { status: 401 });
  const url = await resolveKodikEmbed(new URL(req.url).searchParams.get("source") ?? "");
  return url ? Response.json({ url }) : new Response(null, { status: 404 });
}
