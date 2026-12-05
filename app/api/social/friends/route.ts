import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db.mjs";

export async function GET() {
  const user = await currentUser();
  if (!user || user.isGuest) return Response.json({ friends: [] }, { status: 401 });
  const person = { select: { id: true, name: true } } as const;
  const links = await db.friendship.findMany({
    where: { OR: [{ firstId: user.id }, { secondId: user.id }], acceptedAt: { not: null } },
    include: { first: person, second: person },
  });
  return Response.json({ friends: links.map((link) => link.firstId === user.id ? link.second : link.first) },
    { headers: { "Cache-Control": "private, no-store" } });
}
