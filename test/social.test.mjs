import assert from "node:assert/strict";
import test from "node:test";
import { viewingAchievements } from "../lib/achievements.ts";
import { addWatchRange, finishedWatching, mediaInfo, roomMediaTitle, watchDay, watchDescriptor, watchingStreak, watchSeconds } from "../lib/social.mjs";

test("viewing streaks use calendar days in Moscow", () => {
  const today = watchDay(new Date("2026-12-05T22:00:00Z"));
  assert.equal(today, "2026-12-06");
  assert.deepEqual(watchingStreak(["2026-12-01", "2026-12-02", "2026-12-05"], today), { current: 1, longest: 2 });
  assert.deepEqual(watchingStreak(["2026-12-01", "2026-12-02"], today), { current: 0, longest: 2 });
});

test("watching the same scene twice preserves unique coverage", () => {
  assert.deepEqual(addWatchRange([[0, 40], [70, 90]], 35, 45), [[0, 45], [70, 90]]);
  assert.deepEqual(addWatchRange([], 0.8, 4.7), [[0.8, 4.7]]);
});

test("watch time rounds jitter and excludes pauses, ads and seeks", () => {
  const previous = { at: 1000, position: 15 };
  const sample = { position: 18.9, playing: true, advertising: false };
  assert.equal(watchSeconds(sample, previous, 4900), 4);
  assert.equal(watchSeconds({ ...sample, playing: false }, previous, 4900), 0);
  assert.equal(watchSeconds({ ...sample, advertising: true }, previous, 4900), 0);
  assert.equal(watchSeconds({ ...sample, position: 90 }, previous, 4900), 0);
  assert.equal(watchSeconds({ ...sample, position: 15 }, previous, 4900), 0);
});

test("finishing an episode allows gaps from ad resync while requiring substantial coverage and the ending", () => {
  assert.equal(finishedWatching([[1, 15], [35, 49], [51, 56], [65, 189]], 193), true);
  assert.equal(finishedWatching([[1, 14], [35, 49], [52, 56], [66, 120], [128, 189]], 193), true);
  assert.equal(finishedWatching([[0.5, 14.3], [20.6, 47.7], [61.5, 111.4], [120.8, 166.2], [169.3, 174.1], [181, 185.5]], 193), true);
  assert.equal(finishedWatching([[0.8, 14.1], [35.4, 49.2], [51.5, 56], [65.4, 120], [127.4, 167.8], [169.2, 178.3], [181.1, 190.2]], 193), true);
  assert.equal(finishedWatching([[0.8, 14.1], [35.4, 49.2], [51.5, 56], [65.4, 120], [127.4, 167.8], [169, 173.8], [176.2, 180.8], [181.3, 185.6]], 193), true);
  assert.equal(finishedWatching([[0.77, 14.07], [35.37, 49.21], [51.5, 56.02], [65.45, 119.96], [127.37, 167.8], [170.13, 174.39], [181.61, 185.85]], 193), true);
  assert.equal(finishedWatching([[0, 174]], 193), false);
  assert.equal(finishedWatching([[0, 10], [185, 193]], 193), false);
});

test("changing Kodik translation keeps progress attached to the same episode", () => {
  const media = (episode, translation) => watchDescriptor({
    source: { provider: "kodik", url: `https://kodik.info/find-player?shikimoriID=42897&episode=${episode}&translation=${translation}` },
  });
  assert.equal(media(13, 1).key, "anime:42897:1:13");
  assert.equal(media(13, 2).key, media(13, 1).key);
  assert.notEqual(media(12, 1).key, media(13, 1).key);
});

test("a pasted RUTUBE link uses the episode name from the provider", async (t) => {
  const id = "09630d1500c0ee652ed62028e0b118a5";
  const source = { provider: "rutube", url: `https://rutube.ru/play/embed/${id}` };
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, `https://rutube.ru/api/video/${id}/?format=json`);
    return Response.json({ title: "Смешарики. Азбука дружбы народов, 1 серия. Лучший лучник" });
  });
  const description = watchDescriptor({ source, ...await mediaInfo(source) });
  assert.equal(description.kind, "episode");
  assert.equal(description.episode, 1);
});

test("room listings use the current media title and ignore an old custom name", () => {
  const room = { title: "Старое название комнаты", mediaTitle: "Новый фильм", source: { provider: "rutube" } };
  assert.equal(roomMediaTitle(room), "Новый фильм");
  assert.equal(roomMediaTitle({ ...room, mediaTitle: null }), "Видео без названия");
  assert.equal(roomMediaTitle({ source: { provider: "file", url: "https://example.com/Film%20name.webm" } }), "Film name");
});

test("the profile awards time, streaks and completed titles independently", () => {
  const episode = { key: "anime:42897:1:1", kind: "episode", seriesKey: "anime:42897", season: 1, episode: 1 };
  const earned = viewingAchievements(3600, 3, [episode]).filter((award) => award.earned);
  assert.deepEqual(earned.map(({ id }) => id), ["first-watch", "hour", "three-days", "first-episode"]);
  const season = Array.from({ length: 13 }, (_, index) => ({ ...episode, key: String(index + 1), episode: index + 1 }));
  assert.equal(viewingAchievements(0, 0, season).find(({ id }) => id === "horimiya").earned, true);
});
