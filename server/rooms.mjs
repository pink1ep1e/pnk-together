import { db } from "../lib/db.mjs";
import { parseSource } from "../lib/media-source.mjs";
import { getSession, sessionCookie } from "../lib/session.mjs";

function playback(room) {
  return {
    playing: room.playing, position: room.position, version: room.version,
    changedAt: room.changedAt.getTime(), source: room.source,
  };
}

const messageAuthor = { select: { id: true, name: true } };
const replyPreview = { id: true, text: true, author: messageAuthor };

function message(row) {
  const replyTo = row.replyTo && {
    ...row.replyTo, text: row.replyTo.text.length > 180 ? row.replyTo.text.slice(0, 180) + "…" : row.replyTo.text,
  };
  return { id: row.id, text: row.text, createdAt: row.createdAt.toISOString(), author: row.author, replyTo };
}

function validPosition(position) {
  return Number.isFinite(position) && position >= 0 && position <= 604800;
}

export function bindRooms(io) {
  async function people(roomId) {
    const clients = await io.in(roomId).fetchSockets();
    const members = new Map();
    for (const { data: { user, watching } } of clients) {
      const current = members.get(user.id);
      if (!current || (watching?.updatedAt ?? 0) > (current.watching?.updatedAt ?? 0)) {
        members.set(user.id, { ...user, watching });
      }
    }
    return [...members.values()];
  }

  io.use(async (socket, next) => {
    try {
      const { roomId } = socket.handshake.auth;
      if (typeof roomId !== "string" || !/^[\w-]{24}$/.test(roomId)) return next(new Error("room"));
      const cookie = (socket.request.headers.cookie ?? "").split(/;\s*/).find((part) => part.startsWith(`${sessionCookie}=`));
      const token = cookie?.slice(sessionCookie.length + 1);
      const session = await getSession(token);
      if (!session) return next(new Error("auth"));
      const room = await db.room.findUnique({ where: { id: roomId } });
      if (!room) return next(new Error("room"));
      const { id, name, isGuest } = session.user;
      Object.assign(socket.data, { token, roomId, user: { id, name }, isGuest, owner: !isGuest && room.ownerId === id });
      next();
    } catch (error) {
      console.error("Room handshake failed", error);
      next(new Error("unavailable"));
    }
  });

  io.on("connection", (socket) => {
    const { roomId, user, owner, token, isGuest } = socket.data;
    const personalRoom = `user:${user.id}`;
    const channel = io.to(roomId);
    socket.join(roomId);
    socket.join(personalRoom);
    let lastMessage = 0;
    let lastPosition = 0;

    async function active() {
      if (await getSession(token)) return socket.connected;
      socket.emit("session:expired");
      socket.disconnect(true);
      return false;
    }

    // Revalidate idle connections as well as requests that change data.
    const sessionCheck = setInterval(() => active().catch(console.error), 30_000);
    const broadcastPeople = async () => channel.emit("room:people", await people(roomId));
    socket.on("disconnect", () => {
      clearInterval(sessionCheck);
      void broadcastPeople().catch(console.error);
    });

    function handle(event, work) {
      socket.on(event, async (input, ack) => {
        if (typeof ack !== "function") return;
        try {
          if (!await active()) return ack({ error: "Сессия истекла. Обновите комнату." });
          ack(await work(input));
        } catch (error) {
          console.error(event, error);
          ack({ error: "Не удалось связаться с комнатой. Попробуйте ещё раз." });
        }
      });
    }

    handle("room:snapshot", async () => {
      const [room, rows, online] = await Promise.all([
        db.room.findUniqueOrThrow({ where: { id: roomId } }),
        db.message.findMany({ where: { roomId }, take: 100, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          include: { author: messageAuthor, replyTo: { select: replyPreview } } }),
        people(roomId),
      ]);
      return { playback: playback(room), messages: rows.reverse().map(message), people: online };
    });

    handle("room:clock", () => ({ now: Date.now() }));
    handle("room:guest-name", async (input) => {
      if (!isGuest) return { error: "Имя аккаунта меняется в PNK ID." };
      const name = typeof input?.name === "string" ? input.name.trim().replace(/\s+/gu, " ") : "";
      if (!name || Array.from(name).length > 32 || /[\p{Cc}\p{Cf}]/u.test(name)) {
        return { error: "Введите имя длиной от 1 до 32 символов." };
      }
      if (name === user.name) return {};
      await db.user.update({ where: { id: user.id }, data: { name } });
      const changed = { id: user.id, name };
      const rooms = new Set();
      for (const client of await io.in(personalRoom).fetchSockets()) {
        client.data.user.name = name;
        rooms.add(client.data.roomId);
      }
      io.to([...rooms]).emit("room:profile", changed);
      return {};
    });
    socket.on("room:position", (input) => {
      const now = Date.now();
      if (now - lastPosition < 700 || typeof input?.sourceUrl !== "string" || input.sourceUrl.length > 2048
        || !validPosition(input.position) || typeof input.advertising !== "boolean") return;
      lastPosition = now;
      const watching = { sourceUrl: input.sourceUrl, position: input.position, advertising: input.advertising, updatedAt: now };
      socket.data.watching = watching;
      channel.volatile.emit("room:position", user.id, watching);
    });

    handle("room:source", async (input) => {
      if (!owner) return { error: "Видео управляет ведущий." };
      const source = typeof input === "string" ? parseSource(input.trim()) : null;
      if (!source) return { error: "Ссылка на это видео не поддерживается." };
      const room = await db.room.update({
        where: { id: roomId },
        data: { source, playing: false, position: 0, changedAt: new Date(), version: { increment: 1 } },
      });
      const next = playback(room);
      channel.emit("room:playback", next);
      return { playback: next };
    });

    handle("room:episode", async (input) => {
      if (!owner) return { error: "Видео управляет ведущий." };
      const source = typeof input?.url === "string" ? parseSource(input.url) : null;
      if (!source || typeof input.previous !== "string" || !validPosition(input.position)
        || typeof input.playing !== "boolean") return { error: "Не удалось сохранить выбранную серию." };
      const current = await db.room.findUniqueOrThrow({ where: { id: roomId } });
      if (source.provider === "file" || source.provider !== current.source.provider
        || input.previous !== current.source.url || source.url === current.source.url) return { playback: playback(current) };
      const data = { source, playing: input.playing, position: input.position, changedAt: new Date(), version: { increment: 1 } };
      const result = await db.room.updateMany({ where: { id: roomId, source: { equals: current.source } }, data });
      const latest = playback(await db.room.findUniqueOrThrow({ where: { id: roomId } }));
      if (result.count) channel.emit("room:playback", latest);
      return { playback: latest };
    });

    handle("room:playback", async (input) => {
      if (!owner) return { error: "Видео управляет ведущий." };
      if (!input || !["play", "pause", "seek", "ended"].includes(input.kind)
        || !Number.isInteger(input.version) || !validPosition(input.position)) return { error: "Неверная команда плеера." };
      const current = await db.room.findUniqueOrThrow({ where: { id: roomId } });
      if (input.version !== current.version) return { playback: playback(current) };
      const data = {
        playing: input.kind === "seek" ? current.playing : input.kind === "play",
        position: input.position,
        changedAt: new Date(),
        version: current.version + 1,
      };
      const result = await db.room.updateMany({ where: { id: roomId, version: current.version }, data });
      if (!result.count) {
        const latest = await db.room.findUniqueOrThrow({ where: { id: roomId } });
        return { playback: playback(latest) };
      }
      const next = playback({ ...data, source: current.source });
      channel.emit("room:playback", next);
      return { playback: next };
    });

    handle("room:message", async (input) => {
      const value = typeof input === "string" ? input : input?.text;
      const text = typeof value === "string" ? value.trim() : "";
      const replyToId = input?.replyToId;
      if (!text || text.length > 1000) return { error: "Длина сообщения должна быть от 1 до 1000 символов." };
      if (Date.now() - lastMessage < 500) return { error: "Подождите перед отправкой сообщения." };
      lastMessage = Date.now();
      if (replyToId !== undefined && (typeof replyToId !== "string" || !replyToId || replyToId.length > 100
        || !await db.message.findFirst({ where: { id: replyToId, roomId }, select: { id: true } }))) {
        return { error: "Сообщение для ответа недоступно." };
      }
      const row = await db.message.create({
        data: { text, roomId, authorId: user.id, replyToId },
        include: { replyTo: { select: replyPreview } },
      });
      const item = message({ ...row, author: user });
      channel.emit("room:message", item);
      return { message: item };
    });

    void broadcastPeople().catch(console.error);
  });
}
