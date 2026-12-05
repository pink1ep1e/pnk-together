"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { ChatMessage, EpisodeCommand, GuestNameCommand, MessageCommand, Person, PlaybackCommand, RoomPerson, RoomPlayback, Snapshot, WatchPosition, WatchReport } from "@/lib/room";

function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]) {
  return [...new Map([...existing, ...incoming].map((item) => [item.id, item])).values()]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)).slice(-100);
}

export function useRoom(roomId: string, userId: string) {
  const conn = useRef<Socket | null>(null);
  const clock = useRef(0);
  const [epoch, setEpoch] = useState(0);
  const [playback, setPlayback] = useState<RoomPlayback | null>(null);
  const latest = useRef<RoomPlayback | null>(null);
  const [people, setPeople] = useState<RoomPerson[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<"connecting" | "online" | "offline" | "expired" | "room-expired">("connecting");
  const [error, setError] = useState("");
  const notifyMessage = useRef<() => void>(() => {});

  useEffect(() => {
    let audio: AudioContext | undefined;
    let lastSound = -Infinity;
    const activate = () => {
      try {
        audio ??= new AudioContext();
        if (audio.state === "suspended") void audio.resume().catch(() => {});
      } catch { /* Audio may be disabled in the browser. */ }
    };
    document.addEventListener("pointerdown", activate);
    document.addEventListener("keydown", activate);
    notifyMessage.current = () => {
      if (audio?.state !== "running" || audio.currentTime - lastSound < 0.1) return;
      const start = audio.currentTime;
      lastSound = start;
      const tone = audio.createOscillator();
      const envelope = audio.createGain();
      tone.frequency.setValueAtTime(190, start);
      tone.frequency.exponentialRampToValueAtTime(105, start + 0.09);
      envelope.gain.setValueAtTime(0.001, start);
      envelope.gain.exponentialRampToValueAtTime(0.15, start + 0.012);
      envelope.gain.exponentialRampToValueAtTime(0.001, start + 0.115);
      tone.connect(envelope).connect(audio.destination);
      tone.start();
      tone.stop(start + 0.12);
    };
    return () => {
      notifyMessage.current = () => {};
      document.removeEventListener("pointerdown", activate);
      document.removeEventListener("keydown", activate);
      if (audio) void audio.close().catch(() => {});
    };
  }, []);

  const apply = useCallback((update: RoomPlayback) => {
    if (latest.current && update.version <= latest.current.version) return;
    const state = update.seekedBy ? { ...update, localSeek: update.seekedBy === conn.current?.id } : update;
    latest.current = state;
    setPlayback(state);
  }, []);

  useEffect(() => {
    const socket = io({ auth: { roomId } });
    conn.current = socket;
    let closed = false;
    let connection = 0;
    async function ping() {
      const started = Date.now();
      try {
        const result = await socket.timeout(4000).emitWithAck("room:clock", null) as { now?: number };
        if (!closed && typeof result.now === "number") clock.current = result.now - (started + Date.now()) / 2;
      } catch { /* Keep the last clock offset until the next sample. */ }
    }
    socket.on("connect", async () => {
      const attempt = ++connection;
      try {
        const [snapshot] = await Promise.all([
          socket.timeout(6000).emitWithAck("room:snapshot", null) as Promise<Snapshot & { error?: string }>,
          ping(),
        ]);
        if (closed || attempt !== connection || !socket.connected) return;
        if (snapshot.error) throw new Error(snapshot.error);
        apply(snapshot.playback);
        setPeople(snapshot.people);
        setMessages((old) => mergeMessages(old, snapshot.messages));
        setStatus("online");
        setEpoch((value) => value + 1);
        setError("");
      } catch {
        if (closed || attempt !== connection) return;
        setStatus("offline");
        setError("Не удалось загрузить комнату. Обновите страницу.");
      }
    });
    socket.on("disconnect", () => {
      connection++;
      setStatus((value) => value === "expired" || value === "room-expired" ? value : "offline");
    });
    socket.on("connect_error", (reason) => {
      setStatus(reason.message === "auth" ? "expired" : reason.message === "room-expired" ? "room-expired" : "offline");
    });
    socket.on("session:expired", () => setStatus("expired"));
    socket.on("room:expired", () => setStatus("room-expired"));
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
    const leave = () => socket.disconnect();
    const restore = (event: PageTransitionEvent) => { if (event.persisted) socket.connect(); };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    const timer = window.setInterval(() => { if (socket.connected) void ping(); }, 25000);
    return () => {
      closed = true;
      clearInterval(timer);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
      socket.removeAllListeners();
      socket.disconnect();
      conn.current = null;
    };
  }, [roomId, userId, apply]);

  const send = useCallback(async (event: string, input: PlaybackCommand | EpisodeCommand | MessageCommand | GuestNameCommand | string) => {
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

  return { playback, latest, people, messages, status, error, send, sharePosition, clock, epoch };
}
