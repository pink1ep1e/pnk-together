import assert from "node:assert/strict";
import test from "node:test";
import { kodikSeekTarget, matchesSeek, nativeControlKind, nativePlaybackCommand, parsePlaybackTime } from "../lib/room.ts";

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

test("Kodik play, pause and room snapshots do not request alignment", () => {
  assert.equal(kodikSeekTarget({ ...paused, position: 120, change: "pause" }, -1), undefined);
  assert.equal(kodikSeekTarget({ ...playing, position: 120, change: "play" }, -1), undefined);
  assert.equal(kodikSeekTarget({ ...playing, position: 120 }, -1), undefined);
});

test("Kodik uses a fixed target for each explicit seek and never reapplies it", () => {
  const command = { ...playing, position: 27, change: "seek" };
  assert.deepEqual(kodikSeekTarget(command, 3), { position: 27, version: 4 });
  assert.equal(kodikSeekTarget(command, 4), undefined);
  assert.equal(kodikSeekTarget(command, 5), undefined);
  assert.deepEqual(kodikSeekTarget({ ...command, position: 0, version: 5 }, 4), { position: 0, version: 5 });
});

test("manual playback time accepts seconds and timecodes", () => {
  assert.equal(parsePlaybackTime("42"), 42);
  assert.equal(parsePlaybackTime(" 10:05 "), 605);
  assert.equal(parsePlaybackTime("1:02:03"), 3723);
  assert.equal(parsePlaybackTime("0:65"), null);
  assert.equal(parsePlaybackTime(""), null);
  assert.equal(parsePlaybackTime("999999"), null);
});
