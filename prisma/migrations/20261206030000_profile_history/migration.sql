ALTER TABLE "WatchProgress" ADD COLUMN "sourceUrl" TEXT;

UPDATE "WatchProgress"
SET "sourceUrl" = "key"
WHERE "key" ~ '^(https://|together:)';

UPDATE "WatchProgress" AS progress
SET "sourceUrl" = media.url
FROM (
    SELECT DISTINCT ON ("mediaKey") "mediaKey", "source"->>'url' AS url
    FROM "Room"
    WHERE "mediaKind" = 'movie' AND "mediaKey" IS NOT NULL AND "source"->>'url' IS NOT NULL
    ORDER BY "mediaKey", "changedAt" DESC, "id"
) AS media
WHERE progress."sourceUrl" IS NULL AND progress."kind" = 'movie' AND progress."key" = media."mediaKey";

UPDATE "User"
SET "createdAt" = TIMESTAMPTZ '2026-12-06 00:00:00 Europe/Moscow' AT TIME ZONE 'UTC'
WHERE "createdAt" IS NULL AND NOT "isGuest";
