"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { ChatMessage, EpisodeCommand, GuestNameCommand, MessageCommand, Person, PlaybackCommand, ReactionCommand, ReactionEvent, RoomInvite, RoomPerson, RoomPlayback, Snapshot, WatchPosition, WatchReport } from "@/lib/room";

function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]) {
  return [...new Map([...existing, ...incoming].map((item) => [item.id, item])).values()]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)).slice(-100);
}

function updateReaction(messages: ChatMessage[], { messageId, active, person }: ReactionEvent) {
  return messages.map((message) => {
    if (message.id !== messageId) return message;
    const reactions = message.reactions ?? [];
    if (active && reactions.some(({ id }) => id === person.id)) return message;
    return { ...message, reactions: active ? [...reactions, person] : reactions.filter(({ id }) => id !== person.id) };
  });
}
export function useRoom(roomId: string, userId: string) {
  const conn = useRef<Socket | null>(null);
  const clock = useRef(0);
  const [epoch, setEpoch] = useState(0);
  const [playback, setPlayback] = useState<RoomPlayback | null>(null);
  const latest = useRef<RoomPlayback | null>(null);
  const [people, setPeople] = useState<RoomPerson[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<"connecting" | "online" | "offline" | "expired" | "room-expired" | "room-banned">("connecting");
  const [latency, setLatency] = useState<number | null>(null);
  const [invitation, setInvitation] = useState<RoomInvite | null>(null);
  const [error, setError] = useState("");
  const notifyMessage = useRef<() => void>(() => {});

  useEffect(() => {
    let audio: AudioContext | undefined;
    let sound: AudioBuffer | undefined;
    let closed = false;
    const request = new AbortController();
    let lastSound = -Infinity;
    const activate = () => {
      try {
        audio ??= new AudioContext();
        if (audio.state === "suspended") void audio.resume().catch(() => {});
      } catch { /* Audio may be disabled in the browser. */ }
    };
    void fetch("/chat-notification.wav", { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const bytes = await response.arrayBuffer();
        if (closed) return;
        audio ??= new AudioContext();
        sound = await audio.decodeAudioData(bytes);
      }).catch(() => {});
    document.addEventListener("pointerdown", activate);
    document.addEventListener("keydown", activate);
    notifyMessage.current = () => {
      if (!sound || audio?.state !== "running" || audio.currentTime - lastSound < sound.duration) return;
      lastSound = audio.currentTime;
      const sample = audio.createBufferSource();
      sample.buffer = sound;
      sample.connect(audio.destination);
      sample.start();
    };
    return () => {
      closed = true;
      request.abort();
      notifyMessage.current = () => {};
      document.removeEventListener("pointerdown", activate);
      document.removeEventListener("keydown", activate);
      if (audio) void audio.close().catch(() => {});
    };
  }, []);

  const apply = useCallback((update: RoomPlayback) => {
    const previous = latest.current;
    if (previous && (update.version < previous.version ||
      (update.version === previous.version && update.changedAt <= previous.changedAt))) return;
    const state = update.seekedBy ? { ...update, localSeek: update.seekedBy === conn.current?.id } : update;
    latest.current = state;
    setPlayback(state);
  }, []);

  useEffect(() => {
    const socket = io({ auth: { roomId } });
    conn.current = socket;
    let closed = false;
    let connection = 0;
    let duringSnapshot: ReactionEvent[] | undefined;
    let retry: number | undefined;
    async function ping() {
      const started = Date.now();
      try {
        const result = await socket.timeout(4000).emitWithAck("room:clock", null) as { now?: number };
        if (!closed && typeof result.now === "number") {
          const end = Date.now();
          clock.current = result.now - (started + end) / 2;
          setLatency(end - started);
        }
      } catch { if (!closed) setLatency(null); }
    }
    let terminal = false;
    async function refresh() {
      const attempt = ++connection;
      const reactions: ReactionEvent[] = [];
      duringSnapshot = reactions;
      try {
        const [snapshot] = await Promise.all([
          socket.timeout(6000).emitWithAck("room:snapshot", null) as Promise<Snapshot & { error?: string }>,
          ping(),
        ]);
        if (closed || attempt !== connection || !socket.connected) return;
        if (snapshot.error) throw new Error(snapshot.error);
        apply(snapshot.playback);
        setPeople(snapshot.people);
        setMessages((old) => reactions.reduce(updateReaction, mergeMessages(old, snapshot.messages)));
        setStatus("online");
        setEpoch((value) => value + 1);
        setError("");
      } catch {
        if (closed || attempt !== connection) return;
        setStatus("offline");
        if (!terminal && socket.connected) {
          window.clearTimeout(retry);
          retry = window.setTimeout(() => { if (socket.connected && !document.hidden) void refresh(); }, 3000);
        }
      } finally {
        if (duringSnapshot === reactions) duringSnapshot = undefined;
      }
    }
    socket.on("connect", refresh);
    socket.on("disconnect", () => {
      connection++;
      setLatency(null);
      if (!terminal) setStatus("offline");
    });
    socket.on("connect_error", (reason) => {
      terminal = ["auth", "room-expired", "room-banned"].includes(reason.message);
      setStatus(reason.message === "auth" ? "expired" : reason.message === "room-expired" ? "room-expired" : reason.message === "room-banned" ? "room-banned" : "offline");
    });
    socket.on("session:expired", () => { terminal = true; setStatus("expired"); });
    socket.on("room:expired", () => { terminal = true; setStatus("room-expired"); });
    socket.on("room:kicked", () => { terminal = true; setStatus("room-banned"); });
    socket.on("room:invitation", setInvitation);
    socket.on("room:playback", apply);
    socket.on("room:people", setPeople);
    socket.on("room:profile", (profile: Person) => {
      setPeople((members) => members.map((person) => person.id === profile.id ? { ...person, name: profile.name } : person));
      setMessages((old) => old.map((message) => ({
        ...message,
        author: message.author.id === profile.id ? profile : message.author,
        replyTo: message.replyTo?.author.id === profile.id ? { ...message.replyTo, author: profile } : message.replyTo,
      })));
    });
    socket.on("room:position", (id: string, watching: WatchPosition) => {
      setPeople((members) => members.map((person) => person.id === id && (person.watching?.updatedAt ?? 0) <= watching.updatedAt
        ? { ...person, watching } : person));
    });
    socket.on("room:message", (item: ChatMessage) => {
      setMessages((old) => mergeMessages(old, [item]));
      if (item.author.id !== userId) notifyMessage.current();
    });
    socket.on("room:reaction", (reaction: ReactionEvent) => {
      duringSnapshot?.push(reaction);
      setMessages((old) => updateReaction(old, reaction));
    });
    const leave = () => socket.disconnect();
    const restore = (event: PageTransitionEvent) => { if (event.persisted) wake(); };
    const markOffline = () => {
      if (terminal) return;
      connection++;
      setLatency(null);
      setStatus("offline");
    };
    let hiddenAt = document.hidden ? Date.now() : 0;
    function wake() {
      if (terminal || !navigator.onLine) return;
      setStatus("connecting");
      setLatency(null);
      if (socket.connected) void refresh();
      else socket.connect();
    }
    function visibility() {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= 5000) wake();
      else if (socket.connected) void ping();
    }
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", wake);
    window.addEventListener("offline", markOffline);
    const timer = window.setInterval(() => { if (socket.connected && !document.hidden) void ping(); }, 8000);
    return () => {
      closed = true;
      clearInterval(timer);
      window.clearTimeout(retry);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", markOffline);
      socket.removeAllListeners();
      socket.disconnect();
      conn.current = null;
    };
  }, [roomId, userId, apply]);

  const send = useCallback(async (event: string, input: PlaybackCommand | EpisodeCommand | MessageCommand | GuestNameCommand | ReactionCommand | string
    | { userId: string } | { url: string; title?: string; kind?: string; key?: string }) => {
    const socket = conn.current;
    if (!socket?.connected) {
      setError("Нет подключения к комнате. Попробуйте ещё раз.");
      return false;
    }
    try {
      const result = await socket.timeout(5000).emitWithAck(event, input) as
        { error?: string; playback?: RoomPlayback; message?: ChatMessage };
      setError(result.error || "");
      if (result.playback) apply(result.playback);
      if (result.message) {
        const item = result.message;
        setMessages((old) => mergeMessages(old, [item]));
      }
      return !result.error;
    } catch {
      setError("Сервер комнаты не ответил. Попробуйте ещё раз.");
      return false;
    }
  }, [apply]);

  const sharePosition = useCallback((sample: WatchReport) => {
    conn.current?.volatile.emit("room:position", sample);
  }, []);

  return { playback, latest, people, messages, status, latency, invitation, error, send, sharePosition, clock, epoch };
}
