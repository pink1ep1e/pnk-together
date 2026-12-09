import type { Source } from "./media";

export type Person = { id: string; name: string };
export type AccountPerson = Person & { isGuest: boolean; email: string | null };
export type WatchSample = { sourceUrl: string; position: number; advertising: boolean };
export type WatchPosition = WatchSample & { updatedAt: number };
export type WatchReport = WatchSample & { playing: boolean; version: number; duration?: number };
export type RoomInvite = { roomId: string; title: string; from: string };
export type RoomPerson = Person & { watching?: WatchPosition };
export type Playback = { playing: boolean; position: number; changedAt: number; version: number };
export type RoomPlayback = Playback & { source: Source; change?: PlaybackCommand["kind"]; seekedBy?: string; localSeek?: boolean; adResume?: boolean };
export type RoomInfo = { id: string; title: string; ownerId: string; source: Source };
export type MessagePreview = { id: string; text: string; author: Person };
export type ChatMessage = MessagePreview & { createdAt: string; replyTo?: MessagePreview | null; reactions: Person[] };
export type ReactionCommand = { messageId: string; active: boolean };
export type ReactionEvent = ReactionCommand & { person: Person };
export type MessageCommand = { text: string; replyToId?: string };
export type GuestNameCommand = { name: string };
export type Snapshot = { playback: RoomPlayback; people: RoomPerson[]; messages: ChatMessage[] };
export type PlaybackCommand = { kind: "play" | "pause" | "seek" | "ended"; position: number; version: number; adResume?: boolean };
export type EpisodeCommand = { previous: string; url: string; position: number; playing: boolean };

export function roomTime(playback: Playback, serverNow: number) {
  return playback.position + (playback.playing ? Math.max(0, serverNow - playback.changedAt) / 1000 : 0);
}

export function nativeControlKind(state: Playback, event: string, lastContentMode: string, expected: boolean, started: boolean) {
  if (expected) return;
  if (event === "playing" && !state.playing && lastContentMode !== "playing") return "play";
  if (event === "paused" && state.playing && lastContentMode === "playing") return "pause";
  if (event === "seeked" && started) return "seek";
}

export function matchesSeek(position: number, target: number) {
  return Math.abs(position - target) < 0.8;
}

export function nativePlaybackCommand(state: Playback, mode: string, position: number, duration: number, now: number): PlaybackCommand | undefined {
  if (!Number.isFinite(position) || position < 0) return;
  if (mode === "ended") {
    if (state.playing) return { kind: "ended", position: duration > 0 ? duration : position, version: state.version };
    return;
  }
  if (mode !== "playing" && mode !== "paused") return;
  if ((mode === "playing") !== state.playing) {
    return { kind: mode === "playing" ? "play" : "pause", position, version: state.version };
  }
  const expected = roomTime(state, now);
  const target = duration > 0 ? Math.min(expected, duration) : expected;
  if (Math.abs(position - target) > (state.playing ? 1.65 : 0.35)) {
    return { kind: "seek", position, version: state.version };
  }
}

export function kodikSeekTarget(state: RoomPlayback, lastSeekVersion: number) {
  if (!state.localSeek && state.change === "seek" && state.version > lastSeekVersion) return { position: state.position, version: state.version };
}

export function kodikDriftRate(gap: number, current: number) {
  const magnitude = Math.abs(gap);
  if (magnitude > 10 || (current !== 1 && magnitude > 3)) return gap > 0 ? 1.15 : 0.85;
  return 1;
}
