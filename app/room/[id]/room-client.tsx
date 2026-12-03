"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "@/components/icon";
import { loginHref } from "@/lib/config";
import { providers } from "@/lib/media";
import { attachPlayer, type Player } from "@/lib/player";
import { roomTime, type Person, type Playback, type PlaybackCommand, type RoomInfo } from "@/lib/room";
import { useRoom } from "./use-room";

function formatTime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const sec = String(whole % 60).padStart(2, "0");
  const min = Math.floor(whole / 60) % 60;
  return whole >= 3600 ? `${Math.floor(whole / 3600)}:${String(min).padStart(2, "0")}:${sec}` : `${min}:${sec}`;
}

export function RoomClient({ room, user }: { room: RoomInfo; user: Person }) {
  const { playback, messages, people, status, error, send, clock, epoch } = useRoom(room.id);
  const owner = room.ownerId === user.id;
  const isRutube = room.source.provider === "rutube";
  const mount = useRef<HTMLDivElement>(null);
  const fullscreen = useRef<HTMLDivElement>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const mode = useRef("paused");
  const contentStarted = useRef(false);
  const catchUpPending = useRef(false);
  const syncNow = useRef<() => void>(() => {});
  const adStart = useRef<Playback | null>(null);
  const anchoringAfterAd = useRef(false);
  const volumeRef = useRef(1);
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [offerLocalStart, setOfferLocalStart] = useState(false);
  const [advertisingBreaks, setAdvertisingBreaks] = useState(0);
  const [mediaError, setMediaError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [seeking, setSeeking] = useState<number | null>(null);
  const seekValue = useRef<number | null>(null);
  const [tab, setTab] = useState<"chat" | "people">("chat");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const inviteUrl = useRef<HTMLInputElement>(null);
  const latest = useRef(playback);
  latest.current = playback;
  const ended = useRef<() => void>(() => {});
  const adChanged = useRef<(value: "advertising" | "ad-ended", preroll?: boolean) => void>(() => {});

  ended.current = () => {
    const state = latest.current;
    if (owner && state?.playing && player.current) {
      const end = player.current.duration() || player.current.time();
      if (end > 0) void send("room:playback", { kind: "ended", position: end, version: state.version });
    }
  };

  adChanged.current = (value, preroll) => {
    if (!owner) return;
    const state = latest.current;
    if (value === "advertising") {
      if (state && !adStart.current) {
        const time = player.current?.time();
        const expected = roomTime(state, Date.now() + clock.current);
        const position = !preroll && time != null && Number.isFinite(time)
          ? Math.max(state.position, Math.min(time, expected))
          : state.position;
        adStart.current = { ...state, position };
      }
      return;
    }

    const before = adStart.current;
    adStart.current = null;
    // Let both browsers start their ads independently, then restart the room's
    // content clock at the host's position unless a newer control took over.
    if (!before || !state?.playing || state.version !== before.version + (before.playing ? 0 : 1)) return;
    anchoringAfterAd.current = true;
    void send("room:playback", { kind: "seek", position: before.position, version: state.version })
      .finally(() => { anchoringAfterAd.current = false; });
  };

  useEffect(() => {
    const node = mount.current;
    if (!node) return;
    let active = true;
    setReady(false);
    setBlocked(false);
    setMediaError(false);
    mode.current = "paused";
    contentStarted.current = false;
    catchUpPending.current = false;
    adStart.current = null;
    const timer = window.setTimeout(() => setMediaError(true), 17000);
    const cleanup = attachPlayer(room.source, node, {
      ready(value) {
        if (!active) return;
        clearTimeout(timer);
        player.current = value;
        value.volume(volumeRef.current);
        setReady(true);
        setMediaError(false);
      },
      status(value, ad) {
        if (!active) return;
        const adEnded = value === "ad-ended";
        const firstRutubePlayback = isRutube && value === "playing" && !contentStarted.current;
        mode.current = adEnded ? ad?.contentState ?? "paused" : value;
        if (value === "advertising" || adEnded) adChanged.current(value, ad?.preroll);
        if (adEnded || value === "playing") {
          contentStarted.current = true;
          setBlocked(false);
          setOfferLocalStart(false);
        }
        if (adEnded || firstRutubePlayback) {
          catchUpPending.current = true;
          queueMicrotask(() => { if (active) syncNow.current(); });
        }
        if (adEnded && isRutube) setAdvertisingBreaks((count) => count + 1);
        if (value === "ended") ended.current();
      },
      blocked() { if (active) setBlocked(true); },
      error() { if (active) { clearTimeout(timer); setMediaError(true); } },
    });
    return () => { active = false; clearTimeout(timer); player.current = null; cleanup(); };
  }, [room.source, isRutube, retry]);

  const playLocal = useCallback((adapter: Player) => {
    const handleError = (reason: unknown) => {
      if (!(reason instanceof DOMException) || reason.name !== "AbortError") setBlocked(true);
    };
    try { void Promise.resolve(adapter.play()).catch(handleError); }
    catch (reason) { handleError(reason); }
  }, []);

  const sync = useCallback((force = false) => {
    const adapter = player.current;
    const state = latest.current;
    if (!adapter || !state) return;
    const length = adapter.duration();
    const expected = roomTime(state, Date.now() + clock.current);
    const target = length > 0 ? Math.min(expected, length) : expected;
    if (mode.current === "advertising" || mode.current === "ad-pending" || anchoringAfterAd.current
      || (state.playing && blocked) || (!force && mode.current === "buffering")) return;
    const recovering = catchUpPending.current;
    catchUpPending.current = false;
    const gap = Math.abs(adapter.time() - target);
    const startingRutube = isRutube && state.playing && !contentStarted.current;
    if (!startingRutube && gap > (force || recovering ? 0.04 : state.playing ? 1.25 : 0.6)) adapter.seek(target);
    if (!state.playing) {
      if (force || recovering || mode.current === "playing") adapter.pause();
    } else if (!(length && target >= length - 0.1)
      && (mode.current === "paused" || mode.current === "ended" || (force && mode.current !== "playing"))) {
      playLocal(adapter);
    }
  }, [blocked, clock, isRutube, playLocal]);
  syncNow.current = sync;

  const version = playback?.version;
  useEffect(() => { if (ready) sync(true); }, [version, epoch, ready, sync]);
  const playing = playback?.playing;
  useEffect(() => {
    setOfferLocalStart(false);
    if (!playing || !ready) {
      setBlocked(false);
      return;
    }
    const timer = window.setTimeout(() => {
      if (mode.current !== "playing" && mode.current !== "advertising") setOfferLocalStart(true);
    }, 2000);
    return () => clearTimeout(timer);
  }, [playing, ready, epoch, advertisingBreaks]);
  useEffect(() => {
    if (!ready) return;
    const sample = () => {
      const adapter = player.current;
      if (!adapter) return;
      const total = adapter.duration();
      const time = adapter.time();
      if (Number.isFinite(total)) setDuration(total);
      if (Number.isFinite(time)) setPosition(time);
    };
    sample();
    const display = window.setInterval(sample, 250);
    const resync = window.setInterval(() => sync(), 1500);
    return () => { clearInterval(display); clearInterval(resync); };
  }, [ready, sync]);

  useEffect(() => { if (tab === "chat") chatEnd.current?.scrollIntoView({ block: "nearest" }); }, [messages, tab]);
  useEffect(() => { if (showInvite) inviteUrl.current?.select(); }, [showInvite]);
  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(timeout);
  }, [copied]);

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(window.location.origin + `/room/${room.id}`);
      setCopied(true);
    } catch { setShowInvite(true); }
  }

  function command(kind: PlaybackCommand["kind"], value: number) {
    if (playback && owner && Number.isFinite(value)) {
      void send("room:playback", { kind, position: value, version: playback.version });
    }
  }

  function activate() {
    const adapter = player.current;
    if (!adapter || !playback) return;
    setOfferLocalStart(false);
    setBlocked(false);
    const target = roomTime(playback, Date.now() + clock.current);
    if ((!isRutube || contentStarted.current) && mode.current !== "ad-pending" && mode.current !== "advertising" && target > 0.25) {
      adapter.seek(duration > 0 ? Math.min(target, duration) : target);
    }
    playLocal(adapter);
  }

  function toggle() {
    const adapter = player.current;
    if (!adapter || !playback) return;
    if (playback.playing) {
      command("pause", adapter.time());
    } else {
      const target = duration > 0 && playback.position >= duration - 0.25 ? 0 : playback.position;
      setBlocked(false);
      if ((!isRutube || contentStarted.current) && Math.abs(adapter.time() - target) > 0.25) adapter.seek(target);
      playLocal(adapter);
      command("play", target);
    }
  }

  function commitSeek() {
    if (seekValue.current === null) return;
    command("seek", seekValue.current);
    seekValue.current = null;
    setSeeking(null);
  }

  function changeVolume(value: number, mute: boolean) {
    setVolume(value);
    setMuted(mute);
    volumeRef.current = mute ? 0 : value;
    player.current?.volume(volumeRef.current);
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    if (await send("room:message", text)) setDraft((current) => current.trim() === text ? "" : current);
    setSending(false);
  }

  const online = status === "online";
  const needActivation = playback?.playing && (offerLocalStart || blocked);
  const displayTime = seeking ?? position;

  return <main className="room-layout wrap" id="main">
    <div className="room-heading">
      <div>
        <div className="room-meta"><Icon name="LockIcon" size={13} /> Комната по ссылке</div>
        <h1>{room.title}</h1>
      </div>
      <button className="button primary invite-button" onClick={copyInvite}><Icon name={copied ? "CheckIcon" : "CopyIcon"} /> {copied ? "Ссылка скопирована" : "Пригласить"}</button>
    </div>
    {showInvite && <div className="invite-fallback">
      <label htmlFor="invite-link">Ссылка для друзей</label>
      <input id="invite-link" ref={inviteUrl} readOnly value={window.location.origin + `/room/${room.id}`} onFocus={(event) => event.target.select()} />
      <button className="icon-button" aria-label="Закрыть ссылку" onClick={() => setShowInvite(false)}><Icon name="XIcon" /></button>
    </div>}
    <div className="room-grid">
      <div className="room-video">
        <div className="player" ref={fullscreen}>
          <div className="player-mount" ref={mount} />
          {(!ready || mediaError) && <div className="player-placeholder">
            <Icon name="Play" size={30} />
            <p>{mediaError ? "Видео не удалось загрузить" : "Загружаем видео…"}</p>
            {mediaError && <button className="button secondary" onClick={() => setRetry((value) => value + 1)}><Icon name="RefreshCwIcon" /> Повторить</button>}
          </div>}
        </div>
        <div className="room-controls">
          {owner && <button className="icon-button" onClick={toggle} disabled={!ready || !online || mediaError} aria-label={playback?.playing ? "Пауза для всех" : "Смотреть вместе"}>
            <Icon name={playback?.playing ? "Pause" : "Play"} />
          </button>}
          <span className="room-time">{formatTime(displayTime)}</span>
          <input type="range" min="0" max={duration || 1} step=".1" value={Math.min(displayTime, duration || 1)}
            disabled={!owner || !online || !ready || !duration || mediaError}
            aria-label="Позиция видео"
            onChange={(event) => { seekValue.current = Number(event.target.value); setSeeking(seekValue.current); }}
            onPointerUp={commitSeek} onKeyUp={commitSeek} onBlur={commitSeek}
            onPointerCancel={() => { seekValue.current = null; setSeeking(null); }}
          />
          <span className="room-time">{formatTime(duration)}</span>
          <button className="icon-button" aria-label={muted ? "Включить звук" : "Выключить звук"} disabled={!ready || mediaError} onClick={() => changeVolume(volume || 1, !muted)}>
            <Icon name={muted || !volume ? "Muted" : "Volume"} />
          </button>
          <input className="volume-range" type="range" min="0" max="1" step=".05" value={muted ? 0 : volume}
            aria-label="Громкость" disabled={!ready || mediaError} onChange={(event) => changeVolume(Number(event.target.value), false)} />
          <button className="icon-button" aria-label="На весь экран" onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
            else void fullscreen.current?.requestFullscreen?.().catch(() => {});
          }}><Icon name="Maximize2Icon" /></button>
        </div>
        <div className="room-video-foot">
          <span>{providers[room.source.provider]}</span><span>{owner ? "Вы ведущий" : "Видео управляет ведущий"}</span>
          {ready && !mediaError && needActivation && <button className="button primary" onClick={activate}><Icon name="Play" /> Присоединиться к просмотру</button>}
        </div>
        {status !== "online" && <p className="room-notice" role="status">{status === "connecting" ? "Подключаемся к комнате…" :
          status === "expired" ? <a href={loginHref(`/room/${room.id}`)}>Войти снова через PNK ID</a> : "Соединение с комнатой потеряно."}</p>}
        {error && <p className="error room-notice" role="alert">{error}</p>}
      </div>
      <aside className="room-sidebar" aria-label="Чат и участники">
        <div className="room-tabs">
          <button type="button" aria-pressed={tab === "chat"} onClick={() => setTab("chat")}><Icon name="MessageIcon" size={16} /> Чат</button>
          <button type="button" aria-pressed={tab === "people"} onClick={() => setTab("people")}><Icon name="UsersIcon" size={16} /> Участники <span>{people.length}</span></button>
        </div>
        {tab === "chat" ? <>
          <div className="chat-log" role="log" aria-label="Сообщения">
            {!messages.length && <div className="chat-empty"><Icon name="MessageIcon" size={27} /><p>В чате пока тихо</p><span>Напишите первое сообщение.</span></div>}
            {messages.map((item) => <div className={`chat-message${item.author.id === user.id ? " own-message" : ""}`} key={item.id}>
              <span className="avatar">{item.author.name[0]?.toUpperCase()}</span>
              <div><span className="chat-name">{item.author.name}</span><p>{item.text}</p></div>
            </div>)}
            <div ref={chatEnd} />
          </div>
          <form className="chat-compose" onSubmit={sendMessage}>
            <input aria-label="Сообщение" placeholder="Написать сообщение…" maxLength={1000} value={draft} onChange={(event) => setDraft(event.target.value)} />
            <button type="submit" className="icon-button primary" aria-label="Отправить сообщение" disabled={!draft.trim() || !online || sending}><Icon name="SendIcon" /></button>
          </form>
        </> : <div className="participants">
          {people.map((person) => <div className="participant" key={person.id}><span className="avatar">{person.name[0]?.toUpperCase()}</span><strong>{person.name}</strong>{person.id === room.ownerId && <span className="role-label">Ведущий</span>}</div>)}
        </div>}
      </aside>
    </div>
  </main>;
}
