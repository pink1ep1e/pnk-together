import type { Source } from "./media";

export type Person = { id: string; name: string };
export type Playback = { playing: boolean; position: number; changedAt: number; version: number };
export type RoomPlayback = Playback & { source: Source };
export type RoomInfo = { id: string; title: string; ownerId: string; source: Source };
export type ChatMessage = { id: string; text: string; createdAt: string; author: Person };
export type Snapshot = { playback: RoomPlayback; people: Person[]; messages: ChatMessage[] };
export type PlaybackCommand = { kind: "play" | "pause" | "seek" | "ended"; position: number; version: number };

export function roomTime(playback: Playback, serverNow: number) {
  return playback.position + (playback.playing ? Math.max(0, serverNow - playback.changedAt) / 1000 : 0);
}
