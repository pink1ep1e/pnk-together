import type { Source } from "./media";
import type { readKodikCatalog } from "./kodik-embed.mjs";
import { kodikSelection, parseSource, partnerSource, sameKodikEpisode } from "./media-source.mjs";

type VideoState = { time?: number; duration?: number };
type EmbeddedPlayer = {
  playVideo(): void; pauseVideo(): void; seekTo(time: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number; getDuration(): number; setVolume(volume: number): void;
  getVideoUrl(): string;
};
type VKPlayer = {
  play(): void; pause(): void; seek(time: number): void; setVolume(volume: number): void;
  getCurrentTime(): number; getDuration(): number;
  on(event: string, callback: (state?: VideoState) => void): void;
  destroy(): void;
};
type SDKWindow = Window & {
  YT?: { Player?: new (iframe: HTMLIFrameElement, config: Record<string, unknown>) => EmbeddedPlayer };
  VK?: { VideoPlayer?: (iframe: HTMLIFrameElement) => VKPlayer };
};

export type Player = {
  play(): Promise<void> | void;
  pause(): void;
  seek(time: number): void;
  time(): number;
  duration(): number;
  volume(value: number): void;
  rate?(value: number): void;
  source?(): Source | null;
};

type ContentState = "playing" | "paused";
export type KodikCatalog = ReturnType<typeof readKodikCatalog>;

type Events = {
  ready(player: Player): void;
  status(
    state: ContentState | "buffering" | "ended" | "seeked" | "ad-pending" | "advertising" | "ad-ended",
    ad?: { preroll?: boolean; postroll?: boolean; contentState?: ContentState },
  ): void;
  blocked(): void;
  error(): void;
  kodikCatalog?(catalog: KodikCatalog): void;
};

const scripts = new Map<string, Promise<void>>();
function loadSDK(url: string, available: () => boolean) {
  if (available()) return Promise.resolve();
  const cached = scripts.get(url);
  if (cached) return cached;
  const task = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    const finish = (error?: Error) => {
      clearInterval(poll);
      clearTimeout(timeout);
      if (error) {
        script.remove();
        reject(error);
      } else resolve();
    };
    const poll = window.setInterval(() => { if (available()) finish(); }, 50);
    const timeout = window.setTimeout(() => finish(new Error("Player SDK unavailable")), 12000);
    script.onerror = () => finish(new Error("Player SDK unavailable"));
    document.head.append(script);
  }).catch((error) => {
    scripts.delete(url);
    throw error;
  });
  scripts.set(url, task);
  return task;
}

export function attachPlayer(source: Source, mount: HTMLElement, events: Events) {
  if (source.provider === "file") {
    const video = document.createElement("video");
    video.playsInline = true;
    video.preload = "metadata";
    video.onloadedmetadata = () => events.ready({
      play: () => video.play(), pause: () => video.pause(),
      seek: (time) => { video.currentTime = time; }, time: () => video.currentTime,
      duration: () => video.duration, volume: (value) => { video.volume = value; },
    });
    video.onplaying = () => events.status("playing");
    video.onpause = () => events.status("paused");
    video.onwaiting = () => events.status("buffering");
    video.onended = () => events.status("ended");
    video.onerror = events.error;
    video.src = source.url;
    mount.append(video);
    return () => { video.pause(); video.removeAttribute("src"); video.remove(); video.load(); };
  }

  const iframe = document.createElement("iframe");
  iframe.title = "Видеоплеер";
  iframe.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
  iframe.allowFullscreen = true;
  iframe.referrerPolicy = "origin";
  iframe.onerror = events.error;
  if (partnerSource(source.url)) {
    const controller = new AbortController();
    let cleanup: (() => void) | undefined;
    void fetch(`/api/media/partner?source=${encodeURIComponent(source.url)}`, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Partner player unavailable");
      const { url } = await response.json() as { url: string };
      if (controller.signal.aborted) return;
      const target = new URL(url);
      if (target.protocol !== "https:" || target.origin === window.location.origin) throw new Error("Invalid partner player");
      let time = 0;
      let length = 0;
      let ready = false;
      const send = (api: string, set?: number) => iframe.contentWindow?.postMessage({ api, set }, target.origin);
      function receive(event: MessageEvent) {
        if (event.origin !== target.origin || event.source !== iframe.contentWindow) return;
        let data = event.data;
        try { if (typeof data === "string") data = JSON.parse(data); } catch { return; }
        const name = data?.event;
        const value = Number(data?.answer ?? data?.data);
        if ((name === "time" || name === "seek") && Number.isFinite(value)) time = value;
        if (name === "duration" && Number.isFinite(value)) length = value;
        if (!ready && ["init", "time", "duration", "play"].includes(name)) {
          ready = true;
          events.ready({
            play: () => send("play"), pause: () => send("pause"), seek: (position) => send("seek", position),
            time: () => time, duration: () => length, volume: (level) => send("volume", level),
          });
        }
        if (name === "play") events.status("playing");
        if (name === "pause") events.status("paused");
        if (name === "seek") events.status("seeked");
        if (name === "end") events.status("ended");
      }
      iframe.sandbox.value = "allow-scripts allow-same-origin allow-presentation";
      window.addEventListener("message", receive);
      const poll = window.setInterval(() => { send("time"); if (!length) send("duration"); }, 1000);
      cleanup = () => { window.removeEventListener("message", receive); clearInterval(poll); iframe.remove(); };
      iframe.src = target.href;
      mount.append(iframe);
    }).catch(() => { if (!controller.signal.aborted) events.error(); });
    return () => { controller.abort(); cleanup?.(); };
  }
  const url = new URL(source.url);
  const sdk = window as SDKWindow;
  let closed = false;
  let deferredSrc = false;
  let cleanup: (() => void) | undefined;

  if (source.provider === "peertube") {
    if (url.origin === window.location.origin) {
      events.error();
      return () => {};
    }
    iframe.sandbox.value = "allow-scripts allow-same-origin allow-presentation";
    url.searchParams.set("api", "1");
    url.searchParams.set("p2p", "0");
    let time = 0;
    let duration = 0;
    let lastStatus: string | undefined;
    void import("@peertube/embed-api").then(async ({ PeerTubePlayer }) => {
      if (closed) return;
      const instance = new PeerTubePlayer(iframe);
      cleanup = () => instance.destroy();
      instance.addEventListener("playbackStatusUpdate", (state: { position: number; duration?: number | string; playbackState: string }) => {
        if (closed) return;
        if (Number.isFinite(state.position)) time = state.position;
        const length = Number(state.duration);
        if (Number.isFinite(length)) duration = length;
        const status = state.playbackState;
        if (status === lastStatus) return;
        lastStatus = status;
        if (status === "playing" || status === "paused" || status === "ended") events.status(status);
      });
      await instance.ready;
      if (closed) return;
      events.ready({
        play: () => instance.play(), pause: () => { void instance.pause().catch(() => {}); },
        seek: (value) => { void instance.seek(value).then(() => { time = value; }).catch(() => {}); },
        time: () => time, duration: () => duration,
        volume: (value) => { void instance.setVolume(value).catch(() => {}); },
      });
    }).catch(() => { if (!closed) events.error(); });
  } else if (source.provider === "rutube") {
    let activeSource = source;
    let time = 0;
    let duration = 0;
    let advertising = false;
    let adPending = false;
    let rollActive = false;
    let adClock: number | undefined;
    let contentState: ContentState = "paused";
    let advancing = 0;
    let needsPlaybackState = true;
    const send = (type: string, data = {}) => iframe.contentWindow?.postMessage(JSON.stringify({ type, data }), url.origin);
    const player: Player = {
      play: () => send("player:play"),
      pause: () => send("player:pause"),
      seek: (value) => send("player:setCurrentTime", { time: value }),
      time: () => time, duration: () => duration, volume: (volume) => send("player:setVolume", { volume }),
      source: () => activeSource,
    };
    function reportContent(state: ContentState) {
      contentState = state;
      const resumed = advertising || adPending;
      advertising = false;
      adPending = false;
      rollActive = false;
      adClock = undefined;
      advancing = 0;
      needsPlaybackState = state === "paused";
      if (resumed) events.status("ad-ended", { contentState });
      else events.status(contentState);
    }
    function receive(event: MessageEvent) {
      if (event.origin !== url.origin || event.source !== iframe.contentWindow) return;
      try {
        const { type, data } = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (type === "player:init" || type === "player:ready" || type === "player:playStart"
          || type === "player:playOptionsLoaded" || type === "player:playOptionLoaded") {
          const id = data?.videoId ?? data?.video_id;
          if (typeof id === "string" && /^[a-f0-9]{32}$/i.test(id) && new URL(activeSource.url).pathname.split("/").at(-1) !== id) {
            activeSource = { provider: "rutube", url: `https://rutube.ru/play/embed/${id}` };
            time = 0;
            duration = 0;
          }
        }
        if (type === "player:ready") events.ready(player);
        if (type === "player:currentTime" && Number.isFinite(data?.time) && data.time >= 0) {
          if (!advertising && !adPending) {
            const advance = data.time - time;
            time = data.time;
            if (needsPlaybackState && advance > 0) {
              advancing = advance <= 1.5 ? advancing + 1 : 0;
              if (advancing >= 2) reportContent("playing");
            }
          }
          else if (!rollActive) {
            // Some embeds resume the content clock without emitting adEnd or changeState.
            const previous = adClock;
            adClock = data.time;
            if (previous !== undefined && data.time > previous) {
              time = data.time;
              reportContent("playing");
            }
          }
        }
        if (type === "player:playStart" || (type === "player:durationChange" && !advertising && !adPending)) {
          const length = Number(data?.duration);
          if (Number.isFinite(length) && length > 0) duration = length;
        }
        const adStarted = type === "player:adStart" || (type === "player:rollState" && data?.state === "play");
        const adCompleted = type === "player:adEnd" || (type === "player:rollState" && data?.state === "complete");
        if (adStarted || (adCompleted && (advertising || adPending))) {
          rollActive = adStarted;
          adClock = undefined;
          if (!advertising) {
            const format = String(data?.aformat ?? data?.type ?? "");
            events.status("advertising", { preroll: format.startsWith("preroll"),
              ...(format.startsWith("postroll") ? { postroll: true } : {}) });
          }
          advertising = true;
        } else if (type === "player:changeState") {
          if (data?.state === "advert") {
            adClock = undefined;
            // Some embeds report an advert state before, or without, adStart.
            if (!advertising && !adPending) {
              adPending = true;
              events.status("ad-pending");
            }
          } else if (data?.state === "playing" && !rollActive) {
            reportContent("playing");
          } else if ((data?.state === "pause" || data?.state === "paused") && !advertising && !adPending) {
            // The player can publish a pause while switching between prerolls.
            reportContent("paused");
          } else if (data?.state === "buffering" || data?.state === "seeking") {
            if (!advertising && !adPending) {
              needsPlaybackState = true;
              advancing = 0;
              if (data.state === "buffering") events.status("buffering");
            }
          } else if (data?.state === "seeked") {
            if (!advertising && !adPending) events.status("seeked");
          }
        }
        if (type === "player:playStart" && (advertising || adPending)) reportContent("playing");
        if (type === "player:playComplete" && !advertising && !adPending
          && (duration <= 0 || time >= duration - 3)) events.status("ended");
        if (type === "player:error") events.error();
      } catch { /* An embed can send unrelated messages. */ }
    }
    window.addEventListener("message", receive);
    cleanup = () => window.removeEventListener("message", receive);
  } else if (source.provider === "kodik") {
    let activeSource = source;
    let reported: Source | null = null;
    let time = 0;
    let duration = 0;
    let ready = false;
    let hasPlayed = false;
    let playing = false;
    let rate = 1;
    let timeAt = 0;
    let suppressSeekUntil = 0;
    let seekCandidate: { expected: number; at: number } | null = null;
    let clockJumpAt = 0;
    const send = (method: string, args = {}) => {
      iframe.contentWindow?.postMessage({ key: "kodik_player_api", value: { method, ...args } }, url.origin);
    };
    const player: Player = {
      play: () => send("play"), pause: () => send("pause"),
      seek: (seconds) => {
        suppressSeekUntil = Date.now() + 3000;
        seekCandidate = null;
        clockJumpAt = 0;
        send("seek", { seconds });
      },
      rate: (speed) => { rate = speed; send("speed", { speed }); },
      time: () => time, duration: () => duration,
      volume: (volume) => send("volume", { volume }), source: () => activeSource,
    };
    function markReady() {
      if (ready) return;
      ready = true;
      events.ready(player);
    }
    function receive(event: MessageEvent) {
      if (event.origin !== url.origin || event.source !== iframe.contentWindow) return;
      let payload = event.data;
      try { if (typeof payload === "string") payload = JSON.parse(payload); } catch { return; }
      const { key, value } = payload ?? {};
      if (typeof key !== "string" || !key.startsWith("kodik_player_")) return;
      markReady();
      if (key === "kodik_player_current_episode") {
        const previous = reported;
        reported = kodikSelection(source.url, value);
        if (!reported) return;
        const selectedEpisode = !sameKodikEpisode((previous ?? activeSource).url, reported.url);
        const selectedDub = previous && new URL(previous.url).searchParams.get("translation")
          !== new URL(reported.url).searchParams.get("translation");
        if (!selectedDub && (!selectedEpisode || !previous && url.searchParams.has("episode"))) return;
        const next = kodikSelection(activeSource.url, { season: value?.season, episode: value?.episode,
          translation: selectedDub ? value?.translation : undefined });
        if (next && next.url !== activeSource.url) {
          activeSource = next;
          if (selectedEpisode) {
            time = 0;
            timeAt = 0;
            seekCandidate = null;
            clockJumpAt = 0;
            suppressSeekUntil = Date.now() + 2500;
            duration = 0;
          }
        }
      }
      if (key === "kodik_player_duration_update" && Number.isFinite(value)) duration = value;
      const now = Date.now();
      if (key === "kodik_player_seek" && hasPlayed && timeAt && now >= suppressSeekUntil) {
        // The seek event may contain the old position. Confirm the jump with the content clock.
        const hintedPosition = typeof value === "number" ? value : value?.time;
        if (clockJumpAt && now - clockJumpAt < 1000 && Math.abs(time - hintedPosition) < 2) {
          clockJumpAt = 0;
          seekCandidate = null;
          events.status("seeked");
        } else {
          seekCandidate ??= { expected: time + (playing ? (now - timeAt) * rate / 1000 : 0), at: now };
          send("get_time");
        }
      }
      if (["kodik_player_time", "kodik_player_time_update"].includes(key) && Number.isFinite(value) && value >= 0) {
        const movement = value - time - (playing ? (now - timeAt) * rate / 1000 : 0);
        if (hasPlayed && timeAt && now >= suppressSeekUntil && Math.abs(movement) > 2) clockJumpAt = now;
        time = value;
        timeAt = now;
        if (seekCandidate) {
          const age = now - seekCandidate.at;
          if (age > 1800) seekCandidate = null;
          else if (Math.abs(time - seekCandidate.expected - (playing ? age * rate / 1000 : 0)) > 2) {
            seekCandidate = null;
            clockJumpAt = 0;
            events.status("seeked");
          }
        }
      }
      if (key === "kodik_player_play" || key === "kodik_player_video_started" && !hasPlayed) {
        if (!hasPlayed) suppressSeekUntil = now + 2500;
        hasPlayed = true;
        playing = true;
        events.status("playing");
      }
      if (key === "kodik_player_pause") { playing = false; events.status("paused"); }
      if (key === "kodik_player_video_ended") events.status("ended");
      if (key === "kodik_player_advert_ended") {
        seekCandidate = null;
        clockJumpAt = 0;
        events.status("ad-ended", { contentState: playing ? "playing" : "paused" });
      }
    }
    const load = () => { if (iframe.getAttribute("src")) markReady(); };
    const controller = new AbortController();
    deferredSrc = true;
    void fetch(`/api/media/kodik?source=${encodeURIComponent(source.url)}`, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error("Kodik embed unavailable");
      const { url: actual, catalog } = await response.json() as { url: string; catalog: KodikCatalog | null };
      if (closed) return;
      const resolved = parseSource(actual);
      if (resolved?.provider !== "kodik") throw new Error("Invalid Kodik player");
      const embed = new URL(resolved.url);
      if (catalog) {
        reported = kodikSelection(source.url, { season: catalog.season, episode: catalog.episode,
          translation: { id: catalog.translation } });
        if (catalog.episodes.length || catalog.translations.length) {
          embed.searchParams.set("hide_selectors", "true");
          events.kodikCatalog?.(catalog);
        }
      }
      iframe.src = embed.href;
    }).catch(() => {
      if (closed) return;
      if (url.searchParams.has("translation") || url.pathname === "/find-player" && url.searchParams.has("episode")) events.error();
      else iframe.src = url.href;
    });
    iframe.addEventListener("load", load);
    window.addEventListener("message", receive);
    const timer = window.setInterval(() => send("get_time"), 1000);
    cleanup = () => {
      controller.abort();
      iframe.removeEventListener("load", load);
      window.clearInterval(timer);
      window.removeEventListener("message", receive);
    };
  } else if (source.provider === "youtube") {
    url.searchParams.set("enablejsapi", "1");
    url.searchParams.set("origin", window.location.origin);
    url.searchParams.set("playsinline", "1");
    void loadSDK("https://www.youtube.com/iframe_api", () => Boolean(sdk.YT?.Player)).then(() => {
      if (closed || !sdk.YT?.Player) return;
      new sdk.YT.Player(iframe, { events: {
        onReady: ({ target }: { target: EmbeddedPlayer }) => events.ready({
          play: () => target.playVideo(), pause: () => target.pauseVideo(),
          seek: (time) => target.seekTo(time, true), time: () => target.getCurrentTime(),
          duration: () => target.getDuration(), volume: (value) => target.setVolume(value * 100),
          source: () => parseSource(target.getVideoUrl() || ""),
        }),
        onStateChange: ({ data }: { data: number }) => {
          if (data === 0) events.status("ended");
          if (data === 1) events.status("playing");
          if (data === 2) events.status("paused");
          if (data === 3) events.status("buffering");
        },
        onAutoplayBlocked: events.blocked,
        onError: events.error,
      } });
    }).catch(() => { if (!closed) events.error(); });
  } else {
    void loadSDK("https://vk.com/js/api/videoplayer.js", () => Boolean(sdk.VK?.VideoPlayer)).then(() => {
      if (closed || !sdk.VK?.VideoPlayer) return;
      const instance = sdk.VK.VideoPlayer(iframe);
      cleanup = () => instance.destroy();
      instance.on("inited", () => events.ready({
        play: () => instance.play(), pause: () => instance.pause(),
        seek: (time) => instance.seek(time), time: () => instance.getCurrentTime(),
        duration: () => instance.getDuration(), volume: (value) => instance.setVolume(value),
      }));
      instance.on("started", () => events.status("playing"));
      instance.on("resumed", () => events.status("playing"));
      instance.on("paused", () => events.status("paused"));
      instance.on("ended", () => events.status("ended"));
      instance.on("adStarted", () => events.status("advertising"));
      instance.on("adCompleted", () => events.status("ad-ended"));
      instance.on("autoplaySoundProhibited", events.blocked);
      instance.on("error", events.error);
    }).catch(() => { if (!closed) events.error(); });
  }
  if (!deferredSrc) iframe.src = url.href;
  mount.append(iframe);
  return () => { closed = true; cleanup?.(); iframe.remove(); };
}
