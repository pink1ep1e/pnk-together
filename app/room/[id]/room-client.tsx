"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Icon } from "@/components/icon";
import { Header } from "@/components/header";
import { MediaPicker } from "@/components/media-picker";
import { Avatar } from "@/components/avatar";
import { RoomAttendees } from "@/components/room-attendees";
import { loginHref } from "@/lib/config";
import { attachPlayer, type KodikCatalog, type Player } from "@/lib/player";
import { kodikSelection, sameKodikTitle } from "@/lib/media-source.mjs";
import { kodikDriftRate, kodikSeekTarget, matchesSeek, nativeControlKind, nativePlaybackCommand, roomTime, type AccountPerson, type Person, type Playback, type PlaybackCommand, type RoomInfo, type RoomPerson } from "@/lib/room";
import { useRoom } from "./use-room";
import { RoomChat } from "./room-chat";
import { SeriesMenu } from "./series-menu";

function formatTime(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const sec = String(whole % 60).padStart(2, "0");
  const min = Math.floor(whole / 60) % 60;
  return whole >= 3600 ? `${Math.floor(whole / 3600)}:${String(min).padStart(2, "0")}:${sec}` : `${min}:${sec}`;
}

export function RoomClient({ room, user, identityOrigin }: { room: RoomInfo; user: AccountPerson; identityOrigin: string }) {
  const { playback, latest, messages, people, status, latency, invitation, error, send, sharePosition, clock, epoch } = useRoom(room.id, user.id);
  const owner = !user.isGuest && room.ownerId === user.id;
  const profile = { ...user, name: people.find(({ id }) => id === user.id)?.name ?? user.name };
  const { provider, url } = playback?.source ?? room.source;
  const embedded = provider !== "file";
  const nativeOwner = embedded && owner;
  const isRutube = provider === "rutube";
  const mount = useRef<HTMLDivElement>(null);
  const fullscreen = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const [frameSource, setFrameSource] = useState(room.source);
  const [kodik, setKodik] = useState<{ url: string; catalog: KodikCatalog } | null>(null);
  const [selectingKodik, setSelectingKodik] = useState(false);
  const switchingFrame = useRef(false);
  const unexpectedSource = useRef<{ url: string; since: number } | null>(null);
  const failedSelection = useRef("");
  const lastSharedAt = useRef(0);
  const mode = useRef("paused");
  const contentMode = useRef<"playing" | "paused">("paused");
  const contentStarted = useRef(false);
  const catchUpPending = useRef(false);
  const rutubeSeekUntil = useRef(0);
  const syncNow = useRef<() => void>(() => {});
  const adStart = useRef<(Playback & { sourceUrl: string }) | null>(null);
  const anchoringAfterAd = useRef(false);
  const volumeRef = useRef(1);
  const [ready, setReady] = useState(false);
  const [kodikStartPressed, setKodikStartPressed] = useState(false);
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
  const [friends, setFriends] = useState<Person[]>([]);
  const [invited, setInvited] = useState<string[]>([]);
  useEffect(() => {
    if (tab !== "settings" || user.isGuest) return;
    const request = new AbortController();
    void fetch("/api/social/friends", { signal: request.signal }).then(async (response) => {
      if (response.ok && !request.signal.aborted) {
        const data = await response.json() as { friends: Person[] };
        if (!request.signal.aborted) setFriends(data.friends);
      }
    }).catch(() => {});
    return () => request.abort();
  }, [tab, user.id, user.isGuest]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const inviteUrl = useRef<HTMLInputElement>(null);
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  const nativeSyncUntil = useRef(0);
  const kodikPauseSync = useRef<{ version: number; until: number; acknowledged: boolean } | null>(null);
  const kodikSeekVersion = useRef(-1);
  const kodikPendingSeek = useRef<ReturnType<typeof kodikSeekTarget>>(undefined);
  const kodikClock = useRef({ rate: 1, driftSince: 0, correctedAt: 0 });
  const nativeReplies = useRef<Partial<Record<"playing" | "paused" | "seeked", number>>>({});
  const expectedSeek = useRef(0);
  const pendingSeek = useRef<{ position: number; sourceUrl: string } | null>(null);
  const nativeRequest = useRef<Promise<boolean> | null>(null);
  const prerollStarted = useRef(false);
  const nativeInFlight = useRef<PlaybackCommand | undefined>(undefined);
  const nativeIntent = useRef<{ kind: PlaybackCommand["kind"]; version: number; resumeAt?: number; publishAfter?: number } | null>(null);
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
    const state = latest.current;
    if (state?.source.provider !== "rutube") return;
    if (value === "advertising") {
      if (!adStart.current) {
        const time = player.current?.time();
        const duration = player.current?.duration() ?? 0;
        if (duration > 0 && Math.max(time ?? 0, state.position) >= duration - 3) return;
        const expected = roomTime(state, Date.now() + clock.current);
        const position = time != null && Number.isFinite(time) && (!preroll || time >= state.position - 5)
          ? Math.max(state.position - 5, 0, Math.min(time, expected))
          : state.position;
        adStart.current = { ...state, position, sourceUrl: state.source.url };
      }
      return;
    }

    const before = adStart.current;
    adStart.current = null;
    if (!before || state.source.url !== before.sourceUrl) return;
    const samePlayback = state.playing && (state.version === before.version + (before.playing ? 0 : 1)
      || (state.adResume && state.version === before.version + 1));
    const finishAfterAd = !owner && before.playing && state.change === "ended" && state.version <= before.version + 3
      && state.position - before.position > 4;
    if (!finishAfterAd && (!samePlayback || (!owner && roomTime(state, Date.now() + clock.current) - before.position <= 5))) return;
    anchoringAfterAd.current = true;
    void send("room:playback", { kind: finishAfterAd ? "play" : "seek", position: before.position, version: state.version, adResume: true })
      .finally(() => { anchoringAfterAd.current = false; });
  };

  useEffect(() => {
    if ((provider === "kodik" ? frameSource.url : player.current?.source?.()?.url ?? frameSource.url) === url) return;
    switchingFrame.current = true;
    setFrameSource({ provider, url });
  }, [frameSource.url, provider, url]);

  useEffect(() => {
    const node = mount.current;
    if (!node) return;
    const embeddedFrame = frameSource.provider !== "file";
    const rutubeFrame = frameSource.provider === "rutube";
    const kodikFrame = frameSource.provider === "kodik";
    let active = true;
    setReady(false);
    setKodikStartPressed(false);
    setBlocked(false);
    setMediaError(false);
    setAdvertising(false);
    setPosition(0);
    setDuration(0);
    setSeeking(null);
    seekValue.current = null;
    mode.current = "paused";
    contentMode.current = "paused";
    contentStarted.current = false;
    catchUpPending.current = false;
    rutubeSeekUntil.current = 0;
    adStart.current = null;
    nativeSyncUntil.current = 0;
    kodikPauseSync.current = null;
    kodikSeekVersion.current = -1;
    kodikPendingSeek.current = undefined;
    kodikClock.current = { rate: 1, driftSince: 0, correctedAt: 0 };
    nativeReplies.current = {};
    pendingSeek.current = null;
    nativeRequest.current = null;
    prerollStarted.current = false;
    nativeInFlight.current = undefined;
    nativeIntent.current = null;
    switchingFrame.current = false;
    unexpectedSource.current = null;
    failedSelection.current = "";
    lastSharedAt.current = 0;
    const timer = window.setTimeout(() => setMediaError(true), 17000);
    const cleanup = attachPlayer(frameSource, node, {
      kodikCatalog(catalog) {
        if (active) setKodik({ url: frameSource.url, catalog });
      },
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
        const state = latest.current;
        const previous = mode.current;
        const adEnded = value === "ad-ended";
        const firstPlayback = value === "playing" && !contentStarted.current;
        if (value !== "seeked") mode.current = adEnded ? ad?.contentState ?? "buffering" : value;
        if (embeddedFrame && state && previous !== "advertising" && previous !== "ad-pending"
          && (value === "playing" || value === "paused" || value === "seeked")) {
          const position = player.current?.time() ?? NaN;
          const pause = kodikPauseSync.current;
          const restoringPause = kodikFrame && pause?.version === state.version && Date.now() < pause.until;
          if (kodikFrame && pause?.version === state.version && value === "paused") pause.acknowledged = true;
          const expectedRutubeControl = rutubeFrame && (value === "seeked" || value === "paused")
            && state.playing && Date.now() < rutubeSeekUntil.current;
          const expected = restoringPause || expectedRutubeControl || (Date.now() < (nativeReplies.current[value] ?? 0)
            && (value !== "seeked" || rutubeFrame || matchesSeek(position, expectedSeek.current)));
          if (value !== "seeked" || expected) delete nativeReplies.current[value];
          const kind = nativeControlKind(state, value, contentMode.current, expected, contentStarted.current);
          if (kind === "seek" && Number.isFinite(position)) {
            pendingSeek.current = { position, sourceUrl: player.current?.source?.()?.url ?? frameSource.url };
          } else if (kind && kind !== "seek") {
            nativeIntent.current = { kind, version: state.version,
              resumeAt: !kodikFrame && kind === "play" && firstPlayback ? state.position : undefined,
              publishAfter: rutubeFrame && kind === "pause" ? Date.now() + 850 : undefined };
          } else if (!expected && value === "paused" && !state.playing && contentMode.current === "playing") {
            const inFlight = nativeInFlight.current;
            if (inFlight?.kind === "play" && inFlight.version === state.version) {
              nativeIntent.current = { kind: "pause", version: state.version + 1 };
            } else if (nativeIntent.current?.kind === "play") {
              nativeIntent.current = null;
            }
          }
          if (restoringPause && value !== "seeked") {
            queueMicrotask(() => { if (active) syncNow.current(); });
          }
          if (rutubeFrame && expected && value === "paused" && state.playing) {
            catchUpPending.current = true;
            queueMicrotask(() => { if (active) syncNow.current(); });
          }
        }
        if (value === "playing") delete nativeReplies.current.paused;
        if (rutubeFrame && nativeIntent.current?.publishAfter &&
          (value === "playing" || value === "advertising" || value === "ad-pending")) nativeIntent.current = null;
        if (mode.current === "playing" || mode.current === "paused") contentMode.current = mode.current;
        if (value !== "seeked") setAdvertising(value === "advertising" || value === "ad-pending");
        if (rutubeFrame && owner && state && !state.playing && !contentStarted.current && !prerollStarted.current
          && (value === "advertising" || value === "ad-pending")) {
          // RUTUBE can enter preroll before reporting the user's Play.
          prerollStarted.current = true;
          void send("room:playback", { kind: "play", position: state.position, version: state.version });
        }
        if ((value === "advertising" && !ad?.postroll) || adEnded) adChanged.current(value, ad?.preroll);
        if (adEnded || value === "playing") {
          contentStarted.current = true;
          setBlocked(false);
          setOfferLocalStart(false);
        }
        if ((!kodikFrame && adEnded || firstPlayback && embeddedFrame) && state?.playing) {
          if (!kodikFrame) catchUpPending.current = true;
          queueMicrotask(() => { if (active) syncNow.current(); });
        }
        if (adEnded && rutubeFrame) setAdvertisingBreaks((count) => count + 1);
        if (value === "ended" && (!embeddedFrame || kodikFrame || rutubeFrame)) ended.current();
      },
      blocked() { if (active) setBlocked(true); },
      error() { if (active) { clearTimeout(timer); setMediaError(true); } },
    });
    return () => { active = false; clearTimeout(timer); player.current = null; cleanup(); };
  }, [frameSource, latest, owner, retry, send]);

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
    const kodik = state.source.provider === "kodik";
    const now = Date.now();
    const serverNow = now + clock.current;
    if (kodik) {
      kodikPendingSeek.current = kodikSeekTarget(state, kodikSeekVersion.current) ?? kodikPendingSeek.current;
    }
    const length = adapter.duration();
    const expected = roomTime(state, serverNow);
    const target = length > 0 ? Math.min(expected, length) : expected;
    if (mode.current === "advertising" || mode.current === "ad-pending" || anchoringAfterAd.current
      || (state.playing && (blockedRef.current || (!force && mode.current === "buffering")))) return;
    const kodikPaused = kodik && !state.playing;
    if (kodikPaused && nativeIntent.current?.kind === "play" && nativeIntent.current.version === state.version) return;
    if (kodikPaused && kodikPauseSync.current?.version !== state.version) {
      // Discard local seeks from before the room pause.
      if (mode.current === "playing" || mode.current === "buffering" || nativeReplies.current.playing) {
        pendingSeek.current = null;
        kodikPauseSync.current = { version: state.version, until: 0, acknowledged: false };
      }
    }
    const pause = kodikPaused && kodikPauseSync.current?.version === state.version ? kodikPauseSync.current : null;
    if (pause && (!pause.acknowledged || Date.now() < pause.until)
      && (mode.current === "playing" || mode.current === "buffering" || nativeReplies.current.playing)) {
      delete nativeReplies.current.playing;
      pause.until = Date.now() + 1800;
      nativeSyncUntil.current = pause.until;
      adapter.pause();
      return;
    }
    if (pendingSeek.current?.sourceUrl === state.source.url || nativeInFlight.current?.kind === "seek"
      || (!force && nativeRequest.current) || (nativeIntent.current?.version ?? -1) >= state.version) return;
    const recovering = catchUpPending.current;
    const explicitKodikSeek = kodik && contentStarted.current ? kodikPendingSeek.current : undefined;
    if (nativeOwner && !kodik && !force && !recovering) return;
    catchUpPending.current = false;
    const gap = Math.abs(adapter.time() - target);
    const startingEmbed = embedded && state.playing && !contentStarted.current;
    const rutube = state.source.provider === "rutube";
    const tolerance = rutube ? (recovering || force ? (state.change === "seek" && !recovering ? 0.65 : 1.25) : 5)
      : recovering ? 0.04 : nativeOwner ? (state.playing ? 1.25 : 0.35)
      : force ? 0.04 : state.playing ? 1.25 : 0.6;
    function expect(event: "playing" | "paused" | "seeked") {
      if (!embedded) return;
      const deadline = Date.now() + 900;
      nativeSyncUntil.current = deadline;
      nativeReplies.current[event] = deadline;
    }

    if (kodik) {
      const drift = kodikClock.current;
      const offset = target - adapter.time();
      const checking = state.playing && mode.current === "playing" && contentStarted.current
        && serverNow - state.changedAt >= 4000 && now - drift.correctedAt >= 12000;
      if (!checking || Math.abs(offset) <= 10) drift.driftSince = 0;
      else if (!drift.driftSince) drift.driftSince = now;
      const sustained = checking && drift.driftSince > 0 && now - drift.driftSince >= 2500;
      const autoSeek = sustained && Math.abs(offset) > 20;
      const rate = explicitKodikSeek || autoSeek || !checking ? 1
        : sustained || drift.rate !== 1 ? kodikDriftRate(offset, drift.rate) : 1;
      if (rate !== drift.rate) {
        drift.rate = rate;
        adapter.rate?.(rate);
      }
      if (explicitKodikSeek !== undefined) {
        const { position, version } = explicitKodikSeek;
        kodikPendingSeek.current = undefined;
        kodikSeekVersion.current = version;
        if (kodikPaused) kodikPauseSync.current = { version: state.version, until: Date.now() + 1800, acknowledged: true };
        else if (mode.current === "playing") expect("paused");
        adapter.seek(length > 0 ? Math.min(position, length) : position);
        drift.correctedAt = now;
        drift.driftSince = 0;
      } else if (autoSeek) {
        expect("paused");
        adapter.seek(target);
        drift.correctedAt = now;
        drift.driftSince = 0;
      }
    } else if (!startingEmbed && gap > tolerance && (!rutube || Date.now() >= rutubeSeekUntil.current)) {
      expectedSeek.current = target;
      expect("seeked");
      if (state.playing && rutube) rutubeSeekUntil.current = Date.now() + 4000;
      adapter.seek(target);
    }
    if (!state.playing) {
      if (mode.current === "playing" || mode.current === "buffering" || Date.now() < (nativeReplies.current.playing ?? 0)) {
        expect("paused");
        adapter.pause();
      }
    } else if (!(length && target >= length - 0.1)
      && (mode.current === "paused" || mode.current === "ended" || (force && mode.current !== "playing"))) {
      expect("playing");
      playLocal(adapter);
    }
  }, [clock, embedded, latest, nativeOwner, playLocal]);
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
        sharePosition({ sourceUrl: localSource.url, position: time, duration: total, advertising: isAd,
          playing: mode.current === "playing" && !catchUpPending.current && !pendingSeek.current
            && nativeInFlight.current?.kind !== "seek" && now >= nativeSyncUntil.current, version: state.version });
      }
      const sourceChanged = observed && observed.url !== state.source.url;
      if (sourceChanged && !owner && localSource.provider !== "kodik") {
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
      if (sourceChanged && localSource.url === failedSelection.current) return;
      if (!sourceChanged && kodikPauseSync.current?.version === state.version
        && (!kodikPauseSync.current.acknowledged || now < kodikPauseSync.current.until)) return;
      if (nativeRequest.current || anchoringAfterAd.current) return;
      const intent = nativeIntent.current;
      if (intent && (intent.version > state.version || now < (intent.publishAfter ?? 0))) return;
      nativeIntent.current = null;
      const seek = pendingSeek.current;
      const stillPausingKodik = state.source.provider === "kodik" && state.playing && intent?.kind === "pause"
        && contentMode.current === "paused";
      const command = sourceChanged || isAd ? undefined : intent && (intent.version === state.version || stillPausingKodik)
        ? { kind: intent.kind, position: intent.resumeAt ?? time, version: state.version }
        : seek?.sourceUrl === state.source.url
          ? { kind: "seek" as const, position: seek.position, version: state.version }
        : nativeOwner && state.source.provider !== "kodik" && now >= nativeSyncUntil.current && contentStarted.current
          && (state.source.provider !== "rutube" || mode.current === "ended")
          ? nativePlaybackCommand(state, mode.current, time, total, now + clock.current) : undefined;
      if (!sourceChanged && !command) return;
      let request;
      if (sourceChanged) {
        request = send("room:episode", {
          previous: state.source.url, url: observed.url,
          position: isAd || !Number.isFinite(time) ? 0 : Math.max(0, time),
          playing: mode.current === "playing" || isAd,
        });
      } else if (command) {
        if (command.kind === "seek" || command.kind === "pause") pendingSeek.current = null;
        nativeInFlight.current = command;
        request = send("room:playback", command);
      } else return;
      nativeRequest.current = request;
      void request.then((sent) => {
        if (nativeRequest.current === request) {
          nativeRequest.current = null;
          nativeInFlight.current = undefined;
          if (sourceChanged) failedSelection.current = sent ? "" : localSource.url;
          if (!sent && nativeIntent.current && nativeIntent.current.version > (latest.current?.version ?? -1)) nativeIntent.current = null;
          const confirmed = latest.current;
          if (sent && intent && command?.kind === "pause" && confirmed?.source.provider === "kodik"
            && confirmed.source.url === state.source.url && confirmed.playing && contentMode.current === "paused"
            && !nativeIntent.current) {
            nativeIntent.current = { kind: "pause", version: confirmed.version };
          }
          if (sent && seek && command?.kind === "seek" && state.source.provider !== "kodik"
            && !pendingSeek.current && confirmed?.source.url === seek.sourceUrl
            && confirmed.position !== seek.position) {
            pendingSeek.current = seek;
          }
          if (command?.kind === "play" && intent?.resumeAt !== undefined && Math.abs(time - intent.resumeAt) > 0.6) {
            catchUpPending.current = true;
            syncNow.current();
          }
        }
      });
    };
    sample();
    const display = window.setInterval(sample, 250);
    const resync = window.setInterval(() => sync(), 1500);
    return () => { clearInterval(display); clearInterval(resync); };
  }, [clock, embedded, frameSource, latest, nativeOwner, owner, ready, send, sharePosition, status, sync]);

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
    if (playback && Number.isFinite(value)) {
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
    const target = seekValue.current;
    seekValue.current = null;
    setSeeking(null);
    const state = latest.current;
    if (target === null || !state) return;
    pendingSeek.current = { position: target, sourceUrl: state.source.url };
    player.current?.seek(target);
    setPosition(target);
  }

  function changeVolume(value: number, mute: boolean) {
    setVolume(value);
    setMuted(mute);
    volumeRef.current = mute ? 0 : value;
    player.current?.volume(volumeRef.current);
  }

  const online = status === "online";
  const catalog = provider === "kodik" && kodik && sameKodikTitle(kodik.url, url) ? kodik.catalog : null;
  const canSelectKodik = online && !!playback && !selectingKodik && kodik?.url === url;
  async function selectKodik(kind: "season" | "episode" | "translation", id: number) {
    const state = latest.current;
    if (!catalog || !canSelectKodik || !state || state.source.url !== url) return;
    const source = kodikSelection(url, {
      season: kind === "season" ? id : catalog.season,
      episode: kind === "season" ? 1 : kind === "episode" ? id : catalog.episode,
      translation: kind === "translation" ? { id } : undefined,
    });
    if (!source || source.url === url) return;
    setSelectingKodik(true);
    try {
      await send("room:episode", { previous: url, url: source.url,
        position: kind === "translation" ? roomTime(state, Date.now() + clock.current) : 0, playing: state.playing });
    } finally { setSelectingKodik(false); }
  }
  const needActivation = playback?.playing && (offerLocalStart || blocked);
  const displayTime = seeking ?? position;
  const seekTime = Math.min(displayTime, duration || 1);
  const canControl = ready && online && !!playback && !mediaError;
  const showPlay = ready && !mediaError && (needActivation || (canControl && !playing));
  const showKodikStart = provider === "kodik" && canControl && !playing && !contentStarted.current && !kodikStartPressed;
  function viewingStatus(person: RoomPerson) {
    const watching = person.watching;
    if (!watching || watching.sourceUrl !== url || Date.now() + clock.current - watching.updatedAt > 7000) {
      return { time: "—", advertising: false };
    }
    return { time: formatTime(watching.position), advertising: watching.advertising };
  }
  const roomNotices = <>
    {status !== "online" && <p className="room-notice" role="status">{status === "connecting" ? "Подключаемся к комнате…" :
      status === "room-expired" ? "Срок жизни комнаты истёк." : status === "expired" ? user.isGuest ? <a href={`/room/${room.id}`}>Обновить комнату</a>
        : <a href={loginHref(`/room/${room.id}`)}>Войти снова через PNK ID</a> : "Соединение с комнатой потеряно."}</p>}
    {error && <p className="error room-notice" role="alert">{error}</p>}
  </>;

  if (status === "room-expired") return <main className="center-layout"><div className="center-card">
    <h1>Комната закрыта</h1><p>Комнаты доступны 7 дней с момента создания.</p>
    <a className="button primary" href="/">Вернуться на главную</a>
  </div></main>;
  if (status === "room-banned") return <main className="center-layout"><div className="center-card">
    <h1>Доступ закрыт</h1><p>Ведущий исключил вас из комнаты.</p>
    <a className="button primary" href="/">Вернуться на главную</a>
  </div></main>;

  return <div className="room-shell">
    <Header user={profile} identityOrigin={identityOrigin} room roomTools={<div className="room-header-tools">
      <MediaPicker id="room-media" disabled={!online}
        onSelect={(value, title, film) => send("room:source", { url: value, title, kind: film?.kind, key: film?.imdb ?? film?.id })} />
      <span className="room-network" data-state={online && latency !== null ? latency > 350 ? "slow" : "good" : status}
        aria-label={online && latency !== null ? `Задержка до сервера ${latency} мс` : "Состояние соединения"}>
        <i aria-hidden="true" />
        {online ? latency === null ? "Проверка сети" : `${latency} мс` : status === "connecting" ? "Подключаемся…" : "Нет соединения"}
      </span>
    </div>} />
    <main className="room-layout" id="main">
    <h1 className="visually-hidden">Комната просмотра</h1>
    <div className="room-grid">
      <div className={`room-video${embedded ? " room-video-embed" : ""}${catalog ? " room-video-with-selection" : ""}`}>
        {catalog && <div className="room-series-controls" role="group" aria-label="Выбор для всей комнаты">
          {([
            ["season", "Сезон", catalog.seasons, catalog.season],
            ["episode", "Серия", catalog.episodes, catalog.episode],
            ["translation", "Озвучка", catalog.translations, catalog.translation],
          ] as const).map(([kind, label, options, value]) => options.length > 0 &&
            <SeriesMenu key={kind} label={label} options={options} value={value} disabled={!canSelectKodik}
              onSelect={(id) => void selectKodik(kind, id)} />)}
        </div>}
        <div className="player" ref={fullscreen}>
          <div className="player-mount" ref={mount} />
          {showKodikStart && <button className="player-kodik-start" type="button" aria-label="Смотреть вместе" onClick={() => {
            const state = latest.current;
            const adapter = player.current;
            if (!state || !adapter) return;
            setKodikStartPressed(true);
            nativeReplies.current.playing = Date.now() + 1800;
            playLocal(adapter);
            void send("room:playback", { kind: "play", position: state.position, version: state.version })
              .then((ok) => { if (!ok) setKodikStartPressed(false); });
          }} />}
          {!embedded && <>
            {(!ready || mediaError) && <div className="player-placeholder">
              <Icon name="Play" size={30} />
              <p>{mediaError ? "Видео не удалось загрузить" : "Загружаем видео…"}</p>
              {mediaError && <button className="button secondary" onClick={() => setRetry((value) => value + 1)}><Icon name="RefreshCwIcon" /> Повторить</button>}
            </div>}
            {showPlay && <button className="icon-button player-start"
              onClick={needActivation ? activate : toggle} aria-label={needActivation ? "Присоединиться к просмотру" : "Смотреть вместе"}>
              <Icon name="Play" size={34} />
            </button>}
            <div className="room-notices">{roomNotices}</div>
            <div className="room-controls">
              <input className="room-seek" type="range" min="0" max={duration || 1} step=".1" value={seekTime}
                style={{ "--seek-progress": `${100 * seekTime / (duration || 1)}%` } as CSSProperties}
                disabled={!canControl || !duration}
                aria-label="Позиция видео"
                onChange={(event) => { seekValue.current = Number(event.target.value); setSeeking(seekValue.current); }}
                onPointerUp={commitSeek} onKeyUp={commitSeek} onBlur={commitSeek}
                onPointerCancel={() => { seekValue.current = null; setSeeking(null); }}
              />
              <div className="room-control-row">
                {playing && <button className="icon-button" onClick={toggle} disabled={!canControl} aria-label="Пауза для всех">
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
            {mediaError && <p className="room-notice" role="alert">Плеер недоступен. Обновите страницу или выберите другое видео.</p>}
            {!mediaError && advertising && <p className="room-notice" role="status">Пропускайте рекламу кнопкой в плеере, когда она становится доступна.</p>}
            {!mediaError && needActivation && !advertising && <p className="room-notice" role="status">Нажмите Play в плеере, чтобы разрешить запуск видео в этой вкладке.</p>}
          </div>
        </div>}
      </div>
      <aside className="room-sidebar" aria-label="Чат и настройки комнаты">
        {invitation && invitation.roomId !== room.id && <a className="room-notice" href={`/room/${invitation.roomId}`}>
          {invitation.from} приглашает в «{invitation.title}»</a>}
        <RoomAttendees people={people} identityOrigin={identityOrigin} viewingStatus={viewingStatus}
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
        <RoomChat active={tab === "chat"} messages={messages} userId={user.id} identityOrigin={identityOrigin}
          online={online} onSend={(value) => send("room:message", value)} onReaction={(value) => send("room:reaction", value)} />
        {tab === "settings" && <div className="room-settings">
          {user.isGuest && <GuestName name={profile.name} online={online} onSave={(name) => send("room:guest-name", { name })} />}
          <section aria-label="Настройки комнаты" className="room-settings-card">
            <button type="button" className="room-settings-action" onClick={copyInvite}><Icon name={copied ? "CheckIcon" : "CopyIcon"} /> {copied ? "Ссылка скопирована" : "Скопировать приглашение"}</button>
          </section>
          {!user.isGuest && <section aria-label="Приглашения друзьям" className="room-settings-card">
            <h2>Пригласить друзей</h2>
            {friends.length ? friends.map((person) => <div className="participant" key={person.id}>
              <Avatar person={person} identityOrigin={identityOrigin} />
              <a className="participant-name" href={`/profile/${encodeURIComponent(person.id)}`} target="_blank" rel="noopener noreferrer"><strong>{person.name}</strong></a>
              <button type="button" className="button secondary" disabled={!online || invited.includes(person.id)}
                onClick={async () => { if (await send("room:invite", { userId: person.id })) setInvited((items) => [...items, person.id]); }}>
                {invited.includes(person.id) ? "Отправлено" : "Пригласить"}
              </button>
            </div>) : <a className="room-settings-action" href={`/profile/${encodeURIComponent(user.id)}`}>Найти друзей</a>}
          </section>}
          <section aria-label="Участники комнаты" className="room-settings-card">
            <h2>Участники <span>{people.length}</span></h2>
            {people.map((person) => <div className="participant" key={person.id}>
              {person.id.startsWith("guest_") || user.isGuest ? <Avatar person={person} identityOrigin={identityOrigin} /> :
                <a href={`/profile/${encodeURIComponent(person.id)}`} target="_blank" rel="noopener noreferrer" aria-label={`Профиль ${person.name}`}>
                  <Avatar person={person} identityOrigin={identityOrigin} />
                </a>}
              <div className="participant-name">{person.id.startsWith("guest_") || user.isGuest ? <strong>{person.name}</strong>
                : <a href={`/profile/${encodeURIComponent(person.id)}`} target="_blank" rel="noopener noreferrer"><strong>{person.name}</strong></a>}
                {person.id === room.ownerId && <span className="role-label">Ведущий</span>}</div>
              <span className="participant-time">{viewingStatus(person).time}</span>
              {owner && person.id !== user.id && <button className="icon-button" type="button"
                aria-label={`Исключить ${person.name}`} title="Исключить из комнаты" disabled={!online}
                onClick={() => { if (window.confirm(`Исключить ${person.name} из комнаты?`)) void send("room:kick", { userId: person.id }); }}>
                <Icon name="XIcon" size={15} />
              </button>}
            </div>)}
          </section>
        </div>}
      </aside>
    </div>
    </main>
  </div>;
}

function GuestName({ name, online, onSave }: { name: string; online: boolean; onSave: (name: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState(name);
  const [saving, setSaving] = useState(false);

  return <form className="room-settings-card guest-name" onSubmit={async (event) => {
    event.preventDefault();
    if (!online || saving || !draft.trim() || draft.trim() === name) return;
    setSaving(true);
    try { await onSave(draft); } finally { setSaving(false); }
  }}>
    <div className="id-field">
      <input id="guest-name" value={draft} placeholder=" " maxLength={32} onChange={(event) => setDraft(event.target.value)} />
      <label htmlFor="guest-name">Ваш ник</label>
    </div>
    <button className="button primary" disabled={!online || saving || !draft.trim() || draft.trim() === name}>Сохранить</button>
  </form>;
}
