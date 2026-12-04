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
