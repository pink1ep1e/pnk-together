import assert from "node:assert/strict";
import test from "node:test";
import { matchesSeek, nativeControlKind, nativePlaybackCommand, parsePlaybackTime, shouldAlignKodik } from "../lib/room.ts";

const paused = { playing: false, position: 0, changedAt: 1000, version: 3 };
const playing = { ...paused, playing: true, position: 5, version: 4 };

test("native player publishes playback changes and seeks without echoing ordinary progress", () => {
  assert.deepEqual(nativePlaybackCommand(paused, "playing", 0.1, 120, 1100),
    { kind: "play", position: 0.1, version: 3 });
  assert.equal(nativePlaybackCommand(playing, "playing", 7.2, 120, 3000), undefined);
  assert.deepEqual(nativePlaybackCommand(playing, "paused", 7.2, 120, 3000),
    { kind: "pause", position: 7.2, version: 4 });
  assert.deepEqual(nativePlaybackCommand(playing, "playing", 60, 120, 3000),
    { kind: "seek", position: 60, version: 4 });
  assert.deepEqual(nativePlaybackCommand(paused, "paused", 60, 120, 3000),
    { kind: "seek", position: 60, version: 3 });
  assert.deepEqual(nativePlaybackCommand(playing, "ended", 0, 120, 3000),
    { kind: "ended", position: 120, version: 4 });
});

test("ads, buffering and invalid telemetry cannot move the shared timeline", () => {
  for (const mode of ["advertising", "ad-pending", "buffering"]) {
    assert.equal(nativePlaybackCommand(playing, mode, 80, 120, 3000), undefined);
  }
  assert.equal(nativePlaybackCommand(playing, "playing", NaN, 120, 3000), undefined);
});

test("native pauses are published after playback even when a seek or a buffer occurred", () => {
  assert.equal(nativeControlKind(playing, "seeked", "playing", true, true), undefined);
  assert.equal(nativeControlKind(playing, "buffering", "playing", false, true), undefined);
  assert.equal(nativeControlKind(playing, "paused", "playing", false, true), "pause");
  assert.equal(nativeControlKind(playing, "paused", "playing", true, true), undefined);
  assert.equal(nativeControlKind(playing, "paused", "paused", false, false), undefined);
  assert.equal(nativeControlKind(paused, "playing", "playing", false, true), undefined);
});

test("a new keyboard seek is distinct from an acknowledgement of an earlier position", () => {
  assert.equal(matchesSeek(25.1, 25), true);
  assert.equal(matchesSeek(30, 25), false);
  assert.equal(matchesSeek(20, 25), false);
});

test("Kodik leaves each viewer at their own position on pause and tolerates small drift on play", () => {
  const context = { started: true, initial: false, explicit: false, playing: true, sinceSeek: 9000 };
  assert.equal(shouldAlignKodik(paused, 30, { ...context, initial: true }), false);
  assert.equal(shouldAlignKodik(playing, 10, context), false);
  assert.equal(shouldAlignKodik(playing, 10.1, context), true);
  assert.equal(shouldAlignKodik(playing, 10.1, { ...context, sinceSeek: 1500 }), false);
  assert.equal(nativePlaybackCommand(playing, "playing", 60, 120, 3000, false), undefined);
  assert.equal(nativePlaybackCommand(playing, "paused", 7.2, 120, 3000, false).kind, "pause");
});

test("Kodik still applies an explicit seek and restores saved position after the player starts", () => {
  const context = { started: true, initial: false, explicit: true, playing: false, sinceSeek: 0 };
  assert.equal(shouldAlignKodik(paused, 2, context), true);
  assert.equal(shouldAlignKodik(paused, 2, { ...context, started: false }), false);
  assert.equal(shouldAlignKodik(playing, 4, { ...context, explicit: false, initial: true, playing: true }), true);
});

test("manual playback time accepts seconds and timecodes", () => {
  assert.equal(parsePlaybackTime("42"), 42);
  assert.equal(parsePlaybackTime(" 10:05 "), 605);
  assert.equal(parsePlaybackTime("1:02:03"), 3723);
  assert.equal(parsePlaybackTime("0:65"), null);
  assert.equal(parsePlaybackTime(""), null);
  assert.equal(parsePlaybackTime("999999"), null);
});
