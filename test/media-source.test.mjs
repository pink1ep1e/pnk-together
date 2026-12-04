import assert from "node:assert/strict";
import test from "node:test";
import { parseSource } from "../lib/media-source.mjs";

test("Kodik uses its real embed domain and retains valid episode parameters", () => {
  const url = "https://kodikplayer.com/serial/123/0123456789abcdef01234567/720p";
  assert.deepEqual(parseSource(url + "?season=2&episode=7&untrusted=yes"),
    { provider: "kodik", url: url + "?season=2&episode=7" });
  assert.deepEqual(parseSource("https://kodikplayer.com/find-player?shikimoriID=20"),
    { provider: "kodik", url: "https://kodikplayer.com/find-player?shikimoriID=20&types=anime-serial%2Canime" });
  assert.equal(parseSource("https://kodikplayer.com//attacker.example/find-player?shikimoriID=20"), null);
});
test("PeerTube links resolve to the same embed, and local hosts are rejected", () => {
  const id = "bf1f3fb5-b119-4f9f-9930-8e20e892b898";
  const source = { provider: "peertube", url: `https://video.blender.org/videos/embed/${id}` };
  assert.deepEqual(parseSource(`https://video.blender.org/w/${id}?start=15s`), source);
  assert.deepEqual(parseSource(source.url), source);
  assert.equal(parseSource(`https://127.0.0.1/videos/embed/${id}`), null);
  assert.equal(parseSource(`https://video.internal/videos/embed/${id}`), null);
});
