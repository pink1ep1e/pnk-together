import { db } from "../lib/db.mjs";
import { kodikSelection, parseSource, partnerSource, sameKodikEpisode, sameKodikTitle } from "../lib/media-source.mjs";
import { getKodikCatalog, resolveKodikEmbed } from "../lib/kodik-embed.mjs";
import { partnerEmbedUrl } from "../lib/partner-embeds.mjs";
import { roomExpiresAt } from "../lib/room-lifetime.mjs";
import { getSession, sessionCookie } from "../lib/session.mjs";
import { friendPair, mediaInfo, roomMediaTitle, validProfileId } from "../lib/social.mjs";
import { saveWatchSample } from "./watch-stats.mjs";

function playback(room) {
  return {
    playing: room.playing, position: room.position, version: room.version,
    changedAt: room.changedAt.getTime(), source: room.source,
  };
}

const messageAuthor = { select: { id: true, name: true } };
const replyPreview = { id: true, text: true, author: messageAuthor };
const reactions = { orderBy: [{ createdAt: "asc" }, { userId: "asc" }], select: { user: messageAuthor } };

function message(row) {
  const replyTo = row.replyTo && {
    ...row.replyTo, text: row.replyTo.text.length > 180 ? row.replyTo.text.slice(0, 180) + "…" : row.replyTo.text,
  };
  return { id: row.id, text: row.text, createdAt: row.createdAt.toISOString(), author: row.author, replyTo,
    reactions: row.reactions?.map(({ user }) => user) ?? [] };
}

function validPosition(position) {
  return Number.isFinite(position) && position >= 0 && position <= 604800;
}

export function bindRooms(io) {
  const checkpoints = new Map();

  async function pauseEmptyRoom(roomId) {
    if (io.sockets.adapter.rooms.get(roomId)?.size) return;
    const room = await db.room.findUnique({ where: { id: roomId } });
    if (!room?.playing || io.sockets.adapter.rooms.get(roomId)?.size) return;
    const data = { playing: false, changedAt: new Date(), version: room.version + 1 };
    const result = await db.room.updateMany({ where: { id: roomId, version: room.version }, data });
    if (result.count) io.to(roomId).emit("room:playback", playback({ ...room, ...data }));
  }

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
      const expiresAt = roomExpiresAt(room.createdAt);
      if (expiresAt <= Date.now()) return next(new Error("room-expired"));
      if (room.playing) await pauseEmptyRoom(roomId);
      const { id, name, isGuest } = session.user;
      if (await db.roomBan.findUnique({ where: { roomId_userId: { roomId, userId: id } }, select: { userId: true } })) return next(new Error("room-banned"));
      Object.assign(socket.data, { token, roomId, user: { id, name }, isGuest, expiresAt, owner: !isGuest && room.ownerId === id });
      next();
    } catch (error) {
      console.error("Room handshake failed", error);
      next(new Error("unavailable"));
    }
  });

  io.on("connection", (socket) => {
    const { roomId, user, owner, token, isGuest, expiresAt } = socket.data;
    const personalRoom = `user:${user.id}`;
    const channel = io.to(roomId);
    socket.join(roomId);
    socket.join(personalRoom);
    let lastMessage = 0;
    let lastPosition = 0;
    let watchStart = null;
    let watchWork = Promise.resolve();

    function expire() {
      socket.emit("room:expired");
      socket.disconnect(true);
    }

    const expiry = setTimeout(expire, Math.max(0, expiresAt - Date.now()));

    async function active() {
      if (Date.now() >= expiresAt) { expire(); return false; }
      if (await getSession(token)) return socket.connected;
      socket.emit("session:expired");
      socket.disconnect(true);
      return false;
    }

    // Revalidate idle connections as well as requests that change data.
    const sessionCheck = setInterval(() => active().catch(console.error), 30_000);
    const broadcastPeople = async () => channel.emit("room:people", await people(roomId));
    socket.on("disconnect", () => {
      clearTimeout(expiry);
      clearInterval(sessionCheck);
      void broadcastPeople().catch(console.error);
      const last = checkpoints.get(roomId);
      void (async () => {
        await last?.work;
        await pauseEmptyRoom(roomId);
        if (!io.sockets.adapter.rooms.get(roomId)?.size && checkpoints.get(roomId) === last) checkpoints.delete(roomId);
      })().catch(console.error);
    });

    function handle(event, work) {
      socket.on(event, async (input, ack) => {
        if (typeof ack !== "function") return;
        try {
          if (!await active()) return ack({ error: Date.now() >= expiresAt ? "Срок жизни комнаты истёк." : "Сессия истекла. Обновите комнату." });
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
          include: { author: messageAuthor, replyTo: { select: replyPreview }, reactions } }),
        people(roomId),
      ]);
      return { playback: playback(room), messages: rows.reverse().map(message), people: online };
    });

    handle("room:clock", () => ({ now: Date.now() }));
    handle("room:kick", async ({ userId } = {}) => {
      if (!owner || !validProfileId(userId) || userId === user.id) return { error: "Исключать участников может ведущий." };
      const membership = async () => (await io.in(`user:${userId}`).fetchSockets())
        .filter((client) => client.data.roomId === roomId);
      const members = await membership();
      if (!members.length) return { error: "Участник уже вышел из комнаты." };
      await db.$transaction([
        db.roomBan.upsert({ where: { roomId_userId: { roomId, userId } }, create: { roomId, userId }, update: {} }),
        db.roomInvite.deleteMany({ where: { roomId, userId } }),
      ]);
      for (const client of await membership()) {
        client.emit("room:kicked");
        client.disconnect(true);
      }
      return {};
    });

    handle("room:invite", async ({ userId } = {}) => {
      if (isGuest || !validProfileId(userId) || userId === user.id) return { error: "Пригласить можно друга." };
      const [friendship, ban] = await Promise.all([
        db.friendship.findUnique({ where: { firstId_secondId: friendPair(user.id, userId) } }),
        db.roomBan.findUnique({ where: { roomId_userId: { roomId, userId } } }),
      ]);
      if (!friendship?.acceptedAt || ban) return { error: "Приглашение для этого участника недоступно." };
      const room = await db.room.findUniqueOrThrow({ where: { id: roomId }, select: { source: true, mediaTitle: true } });
      await db.roomInvite.upsert({ where: { roomId_userId: { roomId, userId } }, create: { roomId, userId }, update: { createdAt: new Date() } });
      io.to(`user:${userId}`).emit("room:invitation", { roomId, title: roomMediaTitle(room), from: user.name });
      return {};
    });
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
      if (now >= expiresAt) { expire(); return; }
      if (now - lastPosition < 700 || typeof input?.sourceUrl !== "string" || input.sourceUrl.length > 2048
        || !validPosition(input.position) || typeof input.advertising !== "boolean") return;
      lastPosition = now;
      const watching = { sourceUrl: input.sourceUrl, position: input.position, advertising: input.advertising, updatedAt: now };
      socket.data.watching = watching;
      channel.volatile.emit("room:position", user.id, watching);
      const watchingContent = input.playing === true && !input.advertising && Number.isInteger(input.version);
      socket.data.watchingContentAt = watchingContent ? now : 0;
      if (!isGuest && watchingContent) {
        if (!watchStart || watchStart.sourceUrl !== input.sourceUrl || watchStart.version !== input.version) {
          watchStart = { at: now, position: input.position, sourceUrl: input.sourceUrl, version: input.version };
        } else if (now - watchStart.at >= 3800) {
          const previous = watchStart;
          watchStart = { ...previous, at: now, position: input.position };
          watchWork = watchWork.then(() => saveWatchSample(user.id, roomId, input, previous, now)).catch(console.error);
        }
      } else watchStart = null;
      const last = checkpoints.get(roomId);
      if (!watchingContent || now - (last?.at ?? 0) < 2500) return;
      if (!owner && [...(io.sockets.adapter.rooms.get(roomId) ?? [])].some((id) => {
        const member = io.sockets.sockets.get(id)?.data;
        return member?.owner && member.watchingContentAt > now - 4000;
      })) return;

      const sampledAt = new Date(now);
      const where = { id: roomId, version: input.version, playing: true, source: { path: ["url"], equals: input.sourceUrl }, changedAt: { lt: sampledAt } };
      const work = (async () => {
        await last?.work;
        if (!await getSession(token)) return;
        if (parseSource(input.sourceUrl)?.provider !== "kodik") {
          await db.room.updateMany({ where, data: { position: input.position, changedAt: sampledAt } });
          return;
        }
        // Participant reports update presence. Kodik's persisted clock advances independently.
        const current = await db.room.findFirst({ where, select: { position: true, changedAt: true } });
        if (!current) return;
        const position = Math.min(604800, current.position + (now - current.changedAt.getTime()) / 1000);
        await db.room.updateMany({
          where: { ...where, changedAt: current.changedAt },
          data: { position, changedAt: sampledAt },
        });
      })().catch(console.error);
      checkpoints.set(roomId, { at: now, work });
    });

    handle("room:source", async (input) => {
      const value = typeof input === "string" ? input : input?.url;
      const source = typeof value === "string" ? parseSource(value.trim()) : null;
      if (!source || (partnerSource(source.url) && !partnerEmbedUrl(source.url))) return { error: "Ссылка на это видео не поддерживается." };
      const room = await db.room.update({
        where: { id: roomId },
        data: { source, ...await mediaInfo(source, input?.title, input?.kind, input?.key), playing: false, position: 0, changedAt: new Date(), version: { increment: 1 } },
      });
      const next = playback(room);
      channel.emit("room:playback", next);
      return { playback: next };
    });

    handle("room:episode", async (input) => {
      const source = typeof input?.url === "string" ? parseSource(input.url) : null;
      if (!source || typeof input.previous !== "string" || !validPosition(input.position)
        || typeof input.playing !== "boolean") return { error: "Не удалось сохранить выбранную серию." };
      const current = await db.room.findUniqueOrThrow({ where: { id: roomId } });
      if (source.provider === "file" || source.provider !== current.source.provider
        || input.previous !== current.source.url || source.url === current.source.url) return { playback: playback(current) };
      if (!owner && source.provider !== "kodik") return { error: "Видео управляет ведущий." };
      let position = input.position;
      if (source.provider === "kodik") {
        if (!sameKodikTitle(current.source.url, source.url)) return { error: "Серия принадлежит другому видео." };
        if (!await resolveKodikEmbed(source.url)) return { error: "Kodik не вернул ссылку на выбранную озвучку." };
        const currentUrl = new URL(current.source.url);
        const catalog = !currentUrl.searchParams.has("episode") && input.position > 0
          ? await getKodikCatalog(current.source.url) : null;
        const observed = catalog ? kodikSelection(current.source.url, catalog)?.url : null;
        position = sameKodikEpisode(observed ?? current.source.url, source.url) ? input.position : 0;
      }
      const meta = source.provider === "kodik" ? {} : await mediaInfo(source);
      const data = { source, ...meta, playing: input.playing, position, changedAt: new Date(), version: { increment: 1 } };
      const result = await db.room.updateMany({ where: { id: roomId, source: { equals: current.source } }, data });
      const latest = playback(await db.room.findUniqueOrThrow({ where: { id: roomId } }));
      if (result.count) channel.emit("room:playback", latest);
      return { playback: latest };
    });

    handle("room:playback", async (input) => {
      if (!input || !["play", "pause", "seek", "ended"].includes(input.kind)
        || !Number.isInteger(input.version) || !validPosition(input.position)) return { error: "Неверная команда плеера." };
      const current = await db.room.findUniqueOrThrow({ where: { id: roomId } });
      if (input.version !== current.version) return { playback: playback(current) };
      if (input.kind === "ended" && !owner) return { playback: playback(current) };
      const changedAt = new Date();
      const keepClock = current.source.provider === "kodik" && (input.kind === "play" || input.kind === "pause");
      const position = keepClock
        ? Math.min(604800, current.position + (current.playing ? Math.max(0, changedAt.getTime() - current.changedAt.getTime()) / 1000 : 0))
        : input.position;
      const data = {
        playing: input.kind === "seek" ? current.playing : input.kind === "play",
        position,
        changedAt,
        version: current.version + 1,
      };
      const result = await db.room.updateMany({ where: { id: roomId, version: current.version }, data });
      if (!result.count) {
        const latest = await db.room.findUniqueOrThrow({ where: { id: roomId } });
        return { playback: playback(latest) };
      }
      const next = { ...playback({ ...data, source: current.source }), change: input.kind,
        ...((input.kind === "seek" || input.kind === "play") && input.adResume === true && current.source.provider === "rutube" ? { adResume: true } : {}),
        ...(input.kind === "seek" && current.source.provider === "kodik" ? { seekedBy: socket.id } : {}) };
      channel.emit("room:playback", next);
      return { playback: next };
    });

    handle("room:reaction", async (input) => {
      const { messageId, active } = input ?? {};
      if (!validProfileId(messageId) || typeof active !== "boolean" ||
        !await db.message.findFirst({ where: { id: messageId, roomId }, select: { id: true } })) {
        return { error: "Сообщение для реакции недоступно." };
      }
      const data = { messageId, userId: user.id };
      const result = active ? await db.messageReaction.createMany({ data, skipDuplicates: true }) :
        await db.messageReaction.deleteMany({ where: data });
      if (result.count) channel.emit("room:reaction", { messageId, active, person: user });
      return {};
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
