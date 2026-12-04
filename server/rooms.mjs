import { db } from "../lib/db.mjs";
import { parseSource } from "../lib/media-source.mjs";
import { getSession, sessionCookie } from "../lib/session.mjs";

function playback(room) {
  return {
    playing: room.playing, position: room.position, version: room.version,
    changedAt: room.changedAt.getTime(), source: room.source,
  };
}

function message(row) {
  return { id: row.id, text: row.text, createdAt: row.createdAt.toISOString(), author: row.author };
}

export function bindRooms(io) {
  async function people(roomId) {
    const clients = await io.in(roomId).fetchSockets();
    return [...new Map(clients.map(({ data }) => [data.user.id, data.user])).values()];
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
      Object.assign(socket.data, { token, roomId, user: session.user, owner: room.ownerId === session.user.id });
      next();
    } catch (error) {
      console.error("Room handshake failed", error);
      next(new Error("unavailable"));
    }
  });

  io.on("connection", (socket) => {
    const { roomId, user, owner, token } = socket.data;
    const channel = io.to(roomId);
    socket.join(roomId);
    let lastMessage = 0;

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
          if (!await active()) return ack({ error: "Войдите снова через PNK ID." });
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
          include: { author: { select: { id: true, name: true } } } }),
        people(roomId),
      ]);
      return { playback: playback(room), messages: rows.reverse().map(message), people: online };
    });

    handle("room:clock", () => ({ now: Date.now() }));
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

    handle("room:playback", async (input) => {
      if (!owner) return { error: "Видео управляет ведущий." };
      if (!input || !["play", "pause", "seek", "ended"].includes(input.kind)
        || !Number.isInteger(input.version) || !Number.isFinite(input.position)
        || input.position < 0 || input.position > 604800) return { error: "Неверная команда плеера." };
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
      const text = typeof input === "string" ? input.trim() : "";
      if (!text || text.length > 1000) return { error: "Длина сообщения должна быть от 1 до 1000 символов." };
      if (Date.now() - lastMessage < 500) return { error: "Подождите перед отправкой сообщения." };
      lastMessage = Date.now();
      const row = await db.message.create({ data: { text, roomId, authorId: user.id } });
      const item = message({ ...row, author: user });
      channel.emit("room:message", item);
      return { message: item };
    });

    void broadcastPeople().catch(console.error);
  });
}
