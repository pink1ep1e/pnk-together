"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Icon } from "@/components/icon";
import { Header } from "@/components/header";
import { MediaPicker } from "@/components/media-picker";
import { Avatar } from "@/components/avatar";
import { RoomAttendees } from "@/components/room-attendees";
import { loginHref } from "@/lib/config";
import { providers } from "@/lib/media";
import { attachPlayer, type Player } from "@/lib/player";
import { nativePlaybackCommand, roomTime, type Person, type Playback, type PlaybackCommand, type RoomInfo, type RoomPerson } from "@/lib/room";
import { useRoom } from "./use-room";

function formatTime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const sec = String(whole % 60).padStart(2, "0");
  const min = Math.floor(whole / 60) % 60;
  return whole >= 3600 ? `${Math.floor(whole / 3600)}:${String(min).padStart(2, "0")}:${sec}` : `${min}:${sec}`;
}

const chatTime = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });

export function RoomClient({ room, user, identityOrigin }: { room: RoomInfo; user: Person; identityOrigin: string }) {
  const { playback, messages, people, status, error, send, sharePosition, clock, epoch } = useRoom(room.id);
  const owner = room.ownerId === user.id;
  const { provider, url } = playback?.source ?? room.source;
  const embedded = provider !== "file";
  const nativeOwner = embedded && owner;
  const isRutube = provider === "rutube";
  const mount = useRef<HTMLDivElement>(null);
  const fullscreen = useRef<HTMLDivElement>(null);
  const chatLog = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const [frameSource, setFrameSource] = useState(room.source);
  const switchingFrame = useRef(false);
  const unexpectedSource = useRef<{ url: string; since: number } | null>(null);
  const lastSharedAt = useRef(0);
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
  const [advertising, setAdvertising] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [seeking, setSeeking] = useState<number | null>(null);
  const seekValue = useRef<number | null>(null);
  const [tab, setTab] = useState<"chat" | "settings">("chat");
  const [showSidebar, setShowSidebar] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const inviteUrl = useRef<HTMLInputElement>(null);
  const latest = useRef(playback);
  latest.current = playback;
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  const nativeSyncUntil = useRef(0);
  const nativeRequest = useRef<Promise<boolean> | null>(null);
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
    if (frameSource.url === url || player.current?.source?.()?.url === url) return;
    switchingFrame.current = true;
    setFrameSource({ provider, url });
  }, [frameSource.url, provider, url]);

  useEffect(() => {
    const node = mount.current;
    if (!node) return;
    const embeddedFrame = frameSource.provider !== "file";
    const rutubeFrame = frameSource.provider === "rutube";
    let active = true;
    setReady(false);
    setBlocked(false);
    setMediaError(false);
    setAdvertising(false);
    setPosition(0);
    setDuration(0);
    setSeeking(null);
    seekValue.current = null;
    mode.current = "paused";
    contentStarted.current = false;
    catchUpPending.current = false;
    adStart.current = null;
    nativeSyncUntil.current = 0;
    nativeRequest.current = null;
    switchingFrame.current = false;
    unexpectedSource.current = null;
    lastSharedAt.current = 0;
    const timer = window.setTimeout(() => setMediaError(true), 17000);
    const cleanup = attachPlayer(frameSource, node, {
      ready(value) {
        if (!active) return;
        clearTimeout(timer);
        player.current = value;
        if (!embeddedFrame) value.volume(volumeRef.current);
        setReady(true);
        setMediaError(false);
      },
      status(value, ad) {
        if (!active) return;
        const adEnded = value === "ad-ended";
        const firstRutubePlayback = rutubeFrame && value === "playing" && !contentStarted.current;
        mode.current = adEnded ? ad?.contentState ?? "buffering" : value;
        setAdvertising(value === "advertising" || value === "ad-pending");
        if (value === "advertising" || adEnded) adChanged.current(value, ad?.preroll);
        if (adEnded || value === "playing") {
          contentStarted.current = true;
          setBlocked(false);
          setOfferLocalStart(false);
        }
        if ((adEnded || firstRutubePlayback) && (!owner || !embeddedFrame || latest.current?.playing)) {
          catchUpPending.current = true;
          queueMicrotask(() => { if (active) syncNow.current(); });
        }
        if (adEnded && rutubeFrame) setAdvertisingBreaks((count) => count + 1);
        if (value === "ended" && !embeddedFrame) ended.current();
      },
      blocked() { if (active) setBlocked(true); },
      error() { if (active) { clearTimeout(timer); setMediaError(true); } },
    });
    return () => { active = false; clearTimeout(timer); player.current = null; cleanup(); };
  }, [frameSource, owner, retry]);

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
    const observed = adapter.source?.();
    if (switchingFrame.current || (observed && observed.url !== state.source.url)) return;
    const length = adapter.duration();
    const expected = roomTime(state, Date.now() + clock.current);
    const target = length > 0 ? Math.min(expected, length) : expected;
    if (mode.current === "advertising" || mode.current === "ad-pending" || anchoringAfterAd.current
      || (state.playing && blockedRef.current) || (!force && mode.current === "buffering")) return;
    const recovering = catchUpPending.current;
    if (nativeOwner && !force && !recovering) return;
    catchUpPending.current = false;
    const gap = Math.abs(adapter.time() - target);
    const startingRutube = isRutube && state.playing && !contentStarted.current;
    const tolerance = recovering ? 0.04 : nativeOwner ? (state.playing ? 1.25 : 0.35)
      : force ? 0.04 : state.playing ? 1.25 : 0.6;
    if (!startingRutube && gap > tolerance) {
      if (nativeOwner) nativeSyncUntil.current = Date.now() + 1200;
      adapter.seek(target);
    }
    if (!state.playing) {
      if (mode.current === "playing" || (!nativeOwner && (force || recovering))) {
        if (nativeOwner) nativeSyncUntil.current = Date.now() + 1200;
        adapter.pause();
      }
    } else if (!(length && target >= length - 0.1)
      && (mode.current === "paused" || mode.current === "ended" || (force && mode.current !== "playing"))) {
      if (nativeOwner) nativeSyncUntil.current = Date.now() + 1200;
      playLocal(adapter);
    }
  }, [clock, isRutube, nativeOwner, playLocal]);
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
      if (!embedded) {
        if (Number.isFinite(total)) setDuration(total);
        if (Number.isFinite(time)) setPosition(time);
      }
      const state = latest.current;
      const now = Date.now();
      if (!state || status !== "online" || switchingFrame.current) return;
      const observed = adapter.source?.();
      const localSource = observed ?? frameSource;
      const isAd = mode.current === "advertising" || mode.current === "ad-pending";
      if (Number.isFinite(time) && now - lastSharedAt.current >= 1000) {
        lastSharedAt.current = now;
        sharePosition({ sourceUrl: localSource.url, position: time, advertising: isAd });
      }
      const sourceChanged = observed && observed.url !== state.source.url;
      if (sourceChanged && !owner) {
        if (unexpectedSource.current?.url !== observed.url) {
          unexpectedSource.current = { url: observed.url, since: now };
        } else if (now - unexpectedSource.current.since > 1500) {
          switchingFrame.current = true;
          setFrameSource(state.source);
          setRetry((value) => value + 1);
        }
        return;
      }
      unexpectedSource.current = null;
      if (!nativeOwner || nativeRequest.current || now < nativeSyncUntil.current || anchoringAfterAd.current) return;
      const command = sourceChanged ? undefined : nativePlaybackCommand(state, mode.current, time, total, now + clock.current);
      if (!sourceChanged && !command) return;
      let request;
      if (sourceChanged) {
        request = send("room:episode", {
          previous: state.source.url, url: observed.url,
          position: isAd || !Number.isFinite(time) ? 0 : Math.max(0, time),
          playing: mode.current === "playing" || isAd,
        });
      } else if (command) {
        request = send("room:playback", command);
      } else return;
      nativeRequest.current = request;
      void request.finally(() => {
        if (nativeRequest.current === request) nativeRequest.current = null;
      });
    };
    sample();
    const display = window.setInterval(sample, 250);
    const resync = window.setInterval(() => sync(), 1500);
    return () => { clearInterval(display); clearInterval(resync); };
  }, [clock, embedded, frameSource, nativeOwner, owner, ready, send, sharePosition, status, sync]);

  useEffect(() => {
    const log = chatLog.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, showSidebar, tab]);
  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(document.fullscreenElement === fullscreen.current);
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);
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
  const seekTime = Math.min(displayTime, duration || 1);
  const canControl = ready && online && !!playback && !mediaError;
  const showPlay = ready && !mediaError && (needActivation || (owner && canControl && !playing));
  function viewingLabel(person: RoomPerson) {
    const watching = person.watching;
    if (!watching || watching.sourceUrl !== url || Date.now() + clock.current - watching.updatedAt > 7000) return "—";
    return watching.advertising ? "Реклама" : formatTime(watching.position);
  }
  const roomNotices = <>
    {status !== "online" && <p className="room-notice" role="status">{status === "connecting" ? "Подключаемся к комнате…" :
      status === "expired" ? <a href={loginHref(`/room/${room.id}`)}>Войти снова через PNK ID</a> : "Соединение с комнатой потеряно."}</p>}
    {error && <p className="error room-notice" role="alert">{error}</p>}
  </>;
  const playerTools = <>
    {!advertising && (ready || mediaError) && <button type="button" className="icon-button" aria-label="Перезагрузить плеер" title="Перезагрузить плеер" onClick={() => {
      setFrameSource(playback?.source ?? room.source);
      setRetry((value) => value + 1);
    }}><Icon name="RefreshCwIcon" /></button>}
    <button type="button" className="icon-button player-sidebar-toggle" aria-pressed={showSidebar} aria-label={showSidebar ? "Скрыть чат" : "Показать чат"} title={showSidebar ? "Скрыть чат" : "Показать чат"} onClick={() => setShowSidebar((visible) => !visible)}><Icon name="MessageIcon" /></button>
  </>;

  return <div className="room-shell">
    <Header user={user} identityOrigin={identityOrigin} room roomTools={owner && <MediaPicker id="room-media" disabled={!online} onSelect={(value) => send("room:source", value)} />} />
    <main className="room-layout" id="main">
    <h1 className="visually-hidden">Комната просмотра</h1>
    <div className={`room-grid${showSidebar ? "" : " room-grid-expanded"}`}>
      <div className={`room-video${embedded ? " room-video-embed" : ""}`}>
        <div className="player" ref={fullscreen}>
          <div className="player-mount" ref={mount} />
          {!embedded && <>
            {(!ready || mediaError) && <div className="player-placeholder">
              <Icon name="Play" size={30} />
              <p>{mediaError ? "Видео не удалось загрузить" : "Загружаем видео…"}</p>
              {mediaError && <button className="button secondary" onClick={() => setRetry((value) => value + 1)}><Icon name="RefreshCwIcon" /> Повторить</button>}
            </div>}
            <div className="player-toolbar">{playerTools}</div>
            {showPlay && <button className="icon-button player-start"
              onClick={needActivation ? activate : toggle} aria-label={needActivation ? "Присоединиться к просмотру" : "Смотреть вместе"}>
              <Icon name="Play" size={34} />
            </button>}
            <div className="room-notices">{roomNotices}</div>
            <div className="room-controls">
              <input className="room-seek" type="range" min="0" max={duration || 1} step=".1" value={seekTime}
                style={{ "--seek-progress": `${100 * seekTime / (duration || 1)}%` } as CSSProperties}
                disabled={!owner || !canControl || !duration}
                aria-label="Позиция видео"
                onChange={(event) => { seekValue.current = Number(event.target.value); setSeeking(seekValue.current); }}
                onPointerUp={commitSeek} onKeyUp={commitSeek} onBlur={commitSeek}
                onPointerCancel={() => { seekValue.current = null; setSeeking(null); }}
              />
              <div className="room-control-row">
                {owner && playing && <button className="icon-button" onClick={toggle} disabled={!canControl} aria-label="Пауза для всех">
                  <Icon name="Pause" />
                </button>}
                <button className="icon-button" aria-label={muted ? "Включить звук" : "Выключить звук"} disabled={!ready || mediaError} onClick={() => changeVolume(volume || 1, !muted)}>
                  <Icon name={muted || !volume ? "Muted" : "Volume"} />
                </button>
                <input className="volume-range" type="range" min="0" max="1" step=".05" value={muted ? 0 : volume}
                  aria-label="Громкость" disabled={!ready || mediaError} onChange={(event) => changeVolume(Number(event.target.value), false)} />
                <span className="room-time">{formatTime(displayTime)} / {formatTime(duration)}</span>
              </div>
            </div>
            <button className="icon-button player-fullscreen-toggle" aria-label={isFullscreen ? "Выйти из полноэкранного режима" : "На весь экран"} onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
              else void fullscreen.current?.requestFullscreen?.().catch(() => {});
            }}><Icon name="Maximize2Icon" /></button>
          </>}
        </div>
        {embedded && <div className="room-embed-footer">
          <div className="room-embed-notices">
            {roomNotices}
            {mediaError && <p className="room-notice" role="alert">Управление через площадку недоступно. Перезагрузите плеер, чтобы восстановить синхронизацию.</p>}
            {!mediaError && advertising && <p className="room-notice" role="status">Пропускайте рекламу кнопкой в плеере, когда она становится доступна.</p>}
            {!mediaError && needActivation && !advertising && <p className="room-notice" role="status">Нажмите Play в плеере, чтобы присоединиться к просмотру.</p>}
          </div>
          <div className="room-embed-tools">{playerTools}</div>
        </div>}
      </div>
      {showSidebar && <aside className="room-sidebar" aria-label="Чат и настройки комнаты">
        <RoomAttendees people={people} identityOrigin={identityOrigin} viewingLabel={viewingLabel}
          copied={copied} onInvite={copyInvite} onOpenSettings={() => setTab("settings")} />
        {showInvite && <div className="invite-fallback">
          <div className="id-field">
            <input id="invite-link" ref={inviteUrl} readOnly value={window.location.origin + `/room/${room.id}`} onFocus={(event) => event.target.select()} />
            <label htmlFor="invite-link">Ссылка для друзей</label>
          </div>
          <button className="icon-button" aria-label="Закрыть ссылку" onClick={() => setShowInvite(false)}><Icon name="XIcon" /></button>
        </div>}
        <div className="room-tabs" data-active={tab}>
          <button type="button" aria-pressed={tab === "chat"} onClick={() => setTab("chat")}><Icon name="MessageIcon" size={16} /> Чат</button>
          <button type="button" aria-pressed={tab === "settings"} onClick={() => setTab("settings")}><Icon name="SettingsIcon" size={16} /> Настройки</button>
        </div>
        {tab === "chat" ? <>
          <div className="chat-log" ref={chatLog} role="log" aria-label="Сообщения">
            {!messages.length && <div className="chat-empty"><Icon name="MessageIcon" size={27} /><p>В чате пока тихо</p><span>Напишите первое сообщение.</span></div>}
            {messages.map((item) => <div className={`chat-message${item.author.id === user.id ? " own-message" : ""}`} key={item.id}>
              <Avatar person={item.author} identityOrigin={identityOrigin} />
              <div><div className="chat-message-head"><span className="chat-name">{item.author.name}</span><time dateTime={item.createdAt}>{chatTime.format(new Date(item.createdAt))}</time></div><p>{item.text}</p></div>
            </div>)}
          </div>
          <form className="chat-compose" onSubmit={sendMessage}>
            <div className="id-field">
              <input id="room-message" aria-label="Сообщение" placeholder=" " maxLength={1000} value={draft} onChange={(event) => setDraft(event.target.value)} />
              <label htmlFor="room-message">Написать сообщение…</label>
            </div>
            <button type="submit" className="button primary" disabled={!draft.trim() || !online || sending}><Icon name="SendIcon" /> Отправить</button>
          </form>
        </> : <div className="room-settings">
          <section aria-label="Настройки комнаты" className="room-settings-card">
            <p className="room-source">{providers[provider]} · {owner ? "Вы ведущий" : "Видео управляет ведущий"}</p>
            <button type="button" className="room-settings-action" onClick={copyInvite}><Icon name={copied ? "CheckIcon" : "CopyIcon"} /> {copied ? "Ссылка скопирована" : "Скопировать приглашение"}</button>
            <button type="button" className="room-settings-action" onClick={() => setShowSidebar(false)}><Icon name="MessageIcon" /> Скрыть боковую панель</button>
          </section>
          <section aria-label="Участники комнаты" className="room-settings-card">
            <h2>Участники <span>{people.length}</span></h2>
            {people.map((person) => <div className="participant" key={person.id}>
              <Avatar person={person} identityOrigin={identityOrigin} />
              <div className="participant-name"><strong>{person.name}</strong>{person.id === room.ownerId && <span className="role-label">Ведущий</span>}</div>
              <span className="participant-time">{viewingLabel(person)}</span>
            </div>)}
          </section>
        </div>}
      </aside>}
    </div>
    </main>
  </div>;
}
