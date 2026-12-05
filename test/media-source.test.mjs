import assert from "node:assert/strict";
import test from "node:test";
import { kodikSelection, parseSource, sameKodikEpisode, sameKodikTitle } from "../lib/media-source.mjs";
import { readKodikCatalog, resolveKodikEmbed } from "../lib/kodik-embed.mjs";
import { partnerEmbedUrl } from "../lib/partner-embeds.mjs";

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

test("a partner source resolves only to the configured embed for its film ID", () => {
  const source = "together:vibix:kp:412344";
  const previous = process.env.VIBIX_EMBED_TEMPLATE;
  try {
    process.env.VIBIX_EMBED_TEMPLATE = "https://player.example/film/{kp}";
    assert.deepEqual(parseSource(source), { provider: "vibix", url: source });
    assert.equal(partnerEmbedUrl(source)?.href, "https://player.example/film/412344");
    assert.equal(partnerEmbedUrl("together:vibix:imdb:tt1196946"), null);
    assert.equal(parseSource(source + "?url=https://another.example/"), null);
  } finally {
    if (previous === undefined) delete process.env.VIBIX_EMBED_TEMPLATE;
    else process.env.VIBIX_EMBED_TEMPLATE = previous;
  }
});

test("Kodik series and voice-over choices stay attached to the same title", () => {
  const base = "https://kodikplayer.com/find-player?shikimoriID=42897&types=anime-serial%2Canime";
  const chosen = kodikSelection(base, { season: 1, episode: 3, translation: { id: 609 } });
  assert.equal(chosen.url, base + "&season=1&episode=3&translation=609");
  assert.equal(sameKodikTitle(base, chosen.url), true);
  assert.equal(sameKodikEpisode(base, chosen.url), false);
  assert.equal(sameKodikEpisode(chosen.url, chosen.url.replace("609", "643")), true);
  assert.equal(sameKodikTitle(base, base.replace("42897", "12")), false);
  assert.equal(kodikSelection(base, { season: 0, episode: 0 }).url, base + "&season=0&episode=0");
});

test("a Kodik translation resolves to its own embed without dropping the episode", async (t) => {
  const source = "https://kodikplayer.com/serial/377/0264da67c3d34cd8bd86caa8233e97f5/720p?season=1&episode=2&translation=609";
  const tag = '<option data-media-type="serial" data-id="609" data-media-id="31583" data-media-hash="6f1adcfcd1392ffe5fe454b7da43f597">AniDUB</option>';
  t.mock.method(globalThis, "fetch", async () => new Response(tag));
  assert.equal(await resolveKodikEmbed(source),
    "https://kodikplayer.com/serial/31583/6f1adcfcd1392ffe5fe454b7da43f597/720p?season=1&episode=2");
});

test("the public Kodik wrapper resolves to a direct player with the shared episode", async (t) => {
  const source = "https://kodikplayer.com/find-player?shikimoriID=42&season=1&episode=2";
  t.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    if (url.hostname === "kodik-add.com") return new Response('r.token="0123456789abcdef0123456789abcdef"');
    assert.equal(url.hostname, "v1.kod-api.com");
    assert.equal(url.searchParams.get("shikimoriID"), "42");
    return Response.json({ allowed: 1, link: "//kodikplayer.com/serial/123/0123456789abcdef01234567/720p" });
  });
  assert.equal(await resolveKodikEmbed(source),
    "https://kodikplayer.com/serial/123/0123456789abcdef01234567/720p?season=1&episode=2");
});

test("Kodik room controls read the provider's actual selections", () => {
  const html = `
    <div class="serial-seasons-box"><select><option value="0" selected="selected">Спецвыпуски</option></select></div>
    <div class="serial-series-box">
      <select><option value="1">1 серия</option><option value="2" selected="selected">2 серия</option></select>
    </div>
    <div class="serial-translations-box"><select><option value="609">A &amp; B</option></select></div>
    <script>var translationId = 609;</script>`;
  const catalog = readKodikCatalog(html, new URL("https://kodikplayer.com"));
  assert.equal(catalog.season, 0);
  assert.equal(catalog.episode, 2);
  assert.equal(catalog.translation, 609);
  assert.equal(catalog.translations[0].name, "A & B");
});
