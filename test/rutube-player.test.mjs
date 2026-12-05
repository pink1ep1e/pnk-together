import assert from "node:assert/strict";
import test from "node:test";
import { attachPlayer } from "../lib/player.ts";

function expectRUTUBEToWaitForContent(playThroughApi, resume = "state") {
  const origin = "https://rutube.ru";
  const browser = new EventTarget();
  const sent = [];
  const states = [];
  const frame = {
    contentWindow: { postMessage: (message) => sent.push(JSON.parse(message).type) },
    remove() {},
  };
  let adapter;
  globalThis.window = browser;
  globalThis.document = { createElement: () => frame };

  function receive(type, data) {
    const message = new Event("message");
    Object.assign(message, { origin, source: frame.contentWindow, data: { type, data } });
    browser.dispatchEvent(message);
  }

  const detach = attachPlayer({ provider: "rutube", url: `${origin}/play/embed/video` }, { append() {} }, {
    ready(player) { adapter = player; if (playThroughApi) player.play(); },
    status(state, details) { states.push([state, details]); },
    blocked() {},
    error() {},
  });
  try {
    receive("player:ready");
    receive("player:changeState", { state: "advert" });
    receive("player:changeState", { state: "seeked" });
    receive("player:adEnd", { aformat: "preroll1" });
    receive("player:changeState", { state: "advert" });
    receive("player:adStart", { aformat: "preroll2" });
    receive("player:currentTime", { time: 2 });
    receive("player:currentTime", { time: 3 });
    receive("player:changeState", { state: "playing" });
    receive("player:playComplete");
    assert.equal(adapter.time(), 0);
    receive("player:durationChange", { duration: 20 });
    assert.equal(adapter.duration(), 0);
    receive("player:rollState", { state: "complete", type: "preroll2" });
    receive("player:changeState", { state: "pause" });
    if (resume === "state") receive("player:adEnd", { aformat: "preroll2" });
    receive("player:changeState", { state: "buffering" });

    assert.deepEqual(sent, playThroughApi ? ["player:play"] : []);
    assert.deepEqual(states, [
      ["ad-pending", undefined],
      ["advertising", { preroll: true }],
    ]);

    if (resume === "clock") {
      receive("player:currentTime", { time: 23 });
      assert.equal(adapter.time(), 0);
      receive("player:currentTime", { time: 23 });
      assert.equal(states.length, 2);
      receive("player:currentTime", { time: 23.25 });
      assert.equal(adapter.time(), 23.25);
    } else {
      receive("player:changeState", { state: "playing" });
    }
    assert.deepEqual(states[2], ["ad-ended", { contentState: "playing" }]);
    receive("player:playStart", { duration: "192.08" });
    assert.equal(adapter.duration(), 192.08);
    receive("player:adEnd", { aformat: "preroll2" });
    assert.equal(states.length, 3);
    receive("player:changeState", { state: "pause" });
    assert.deepEqual(states[3], ["paused", undefined]);
    receive("player:currentTime", { time: 23 });
    receive("player:changeState", { state: "buffering" });
    receive("player:currentTime", { time: 25 });
    receive("player:currentTime", { time: 25.25 });
    assert.deepEqual(states.at(-1), ["buffering", undefined]);
    receive("player:currentTime", { time: 25.5 });
    assert.deepEqual(states.at(-1), ["playing", undefined]);
    const episode = "0123456789abcdef0123456789abcdef";
    receive("player:init", { videoId: episode });
    assert.deepEqual(adapter.source(), { provider: "rutube", url: `${origin}/play/embed/${episode}` });
    assert.equal(adapter.time(), 0);
  } finally {
    detach();
    delete globalThis.window;
    delete globalThis.document;
  }
}

test("RUTUBE waits for content after consecutive ads even when adStart is missing", () => {
  expectRUTUBEToWaitForContent(true);
});

test("RUTUBE detects preroll after Play inside the embed", () => {
  expectRUTUBEToWaitForContent(false);
});

test("RUTUBE recovers from missing ad completion events when the content clock resumes", () => {
  expectRUTUBEToWaitForContent(false, "clock");
});
