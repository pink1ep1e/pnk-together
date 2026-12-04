import { currentUser } from "@/lib/auth";
import { partnerEmbedUrl } from "@/lib/partner-embeds.mjs";

export async function GET(req: Request) {
  if (!await currentUser()) return new Response(null, { status: 401 });
  const url = partnerEmbedUrl(new URL(req.url).searchParams.get("source") ?? "");
  if (!url) return new Response(null, { status: 404 });
  return Response.json({ url: url.href }, { headers: { "Cache-Control": "private, no-store" } });
}
