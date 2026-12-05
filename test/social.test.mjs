import assert from "node:assert/strict";
import test from "node:test";
import { addWatchRange, watchDay, watchDescriptor, watchingStreak } from "../lib/social.mjs";

test("viewing streaks use calendar days in Moscow", () => {
  const today = watchDay(new Date("2026-12-05T22:00:00Z"));
  assert.equal(today, "2026-12-06");
  assert.deepEqual(watchingStreak(["2026-12-01", "2026-12-02", "2026-12-05"], today), { current: 1, longest: 2 });
  assert.deepEqual(watchingStreak(["2026-12-01", "2026-12-02"], today), { current: 0, longest: 2 });
});

test("watching the same scene twice preserves unique coverage", () => {
  assert.deepEqual(addWatchRange([[0, 40], [70, 90]], 35, 45), [[0, 45], [70, 90]]);
});

test("changing Kodik translation keeps progress attached to the same episode", () => {
  const media = (episode, translation) => watchDescriptor({
    source: { provider: "kodik", url: `https://kodik.info/find-player?shikimoriID=42897&episode=${episode}&translation=${translation}` },
  });
  assert.equal(media(13, 1).key, "anime:42897:1:13");
  assert.equal(media(13, 2).key, media(13, 1).key);
  assert.notEqual(media(12, 1).key, media(13, 1).key);
});
