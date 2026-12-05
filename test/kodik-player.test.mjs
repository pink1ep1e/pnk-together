import assert from "node:assert/strict";
import test from "node:test";
import { attachPlayer } from "../lib/player.ts";

test("Kodik confirms native seeks in either event order and suppresses API echoes", (t) => {
  const origin = "https://kodikplayer.com";
  const url = `${origin}/serial/123/0123456789abcdef01234567/720p`;
  const browser = Object.assign(new EventTarget(), { setInterval: () => 1, clearInterval() {} });
  const frame = Object.assign(new EventTarget(), { contentWindow: { postMessage() {} }, remove() {} });
  const states = [];
  let time = 1000;
  let player;
  t.mock.method(Date, "now", () => time);
  t.mock.method(globalThis, "fetch", async () => Response.json({ url }));
  globalThis.window = browser;
  globalThis.document = { createElement: () => frame };

  function receive(key, value) {
    const message = new Event("message");
    Object.assign(message, { origin, source: frame.contentWindow, data: { key: `kodik_player_${key}`, value } });
    browser.dispatchEvent(message);
  }

  const detach = attachPlayer({ provider: "kodik", url }, { append() {} }, {
    ready(value) { player = value; }, status(state) { states.push(state); }, blocked() {}, error() {},
  });
  try {
    receive("play");
    time += 3500;
    receive("time", 7);
    receive("seek", { time: 7 });
    receive("time", 7.1);
    assert.deepEqual(states, ["playing"]);
    receive("time", 27);
    assert.deepEqual(states, ["playing", "seeked"]);

    time += 1000;
    receive("time", 62);
    receive("seek", { time: 62 });
    assert.deepEqual(states, ["playing", "seeked", "seeked"]);

    player.seek(90);
    receive("seek", { time: 62 });
    receive("time", 90);
    time += 1500;
    receive("seek", { time: 90 });
    assert.deepEqual(states, ["playing", "seeked", "seeked"]);
  } finally {
    detach();
    delete globalThis.window;
    delete globalThis.document;
  }
});
