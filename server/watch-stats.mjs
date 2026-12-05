import { db } from "../lib/db.mjs";
import { addWatchRange, watchDay, watchDescriptor } from "../lib/social.mjs";

export async function saveWatchSample(userId, roomId, sample, previous, now) {
  const elapsed = (now - previous.at) / 1000;
  const advance = sample.position - previous.position;
  if (elapsed < 2 || elapsed > 9 || advance < 0.4 || advance > elapsed * 1.65 + 1) return;
  const room = await db.room.findUnique({ where: { id: roomId } });
  if (!room?.playing || room.version !== sample.version || room.source.url !== sample.sourceUrl) return;
  const media = watchDescriptor(room);
  const seconds = Math.max(1, Math.floor(Math.min(elapsed, advance + 0.5)));
  const at = new Date(now);
  const day = watchDay(at);
  const duration = Number.isFinite(sample.duration) && sample.duration >= 10 && sample.duration <= 604800
    ? Math.ceil(sample.duration) : undefined;
  await db.$transaction(async (tx) => {
    const claimed = await tx.user.updateMany({
      where: { id: userId, OR: [{ lastWatchAt: null }, { lastWatchAt: { lte: new Date(now - seconds * 1000) } }] },
      data: { lastWatchAt: at },
    });
    if (!claimed.count) return;
    const where = { userId_key: { userId, key: media.key } };
    const record = await tx.watchProgress.findUnique({ where });
    const watchedRanges = addWatchRange(record?.watchedRanges ?? [], previous.position, sample.position);
    const length = duration ?? record?.duration;
    const coverage = watchedRanges.reduce((total, [start, end]) => total + Math.max(0, Math.min(end, length ?? end) - start), 0);
    const completedAt = record?.completedAt ?? (length && coverage >= length * 0.9 ? at : null);
    await tx.watchProgress.upsert({ where,
      create: { userId, ...media, seconds, duration, watchedRanges, completedAt },
      update: { title: media.title, seconds: { increment: seconds }, duration, watchedRanges, completedAt },
    });
    await tx.watchDay.upsert({ where: { userId_day: { userId, day } },
      create: { userId, day, seconds }, update: { seconds: { increment: seconds } } });
  });
}
