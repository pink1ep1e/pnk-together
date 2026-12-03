import type { Source } from "./media";

type VideoState = { time?: number; duration?: number };
type EmbeddedPlayer = {
  playVideo(): void; pauseVideo(): void; seekTo(time: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number; getDuration(): number; setVolume(volume: number): void;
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
};

type ContentState = "playing" | "paused";

type Events = {
  ready(player: Player): void;
  status(
    state: ContentState | "buffering" | "ended" | "ad-pending" | "advertising" | "ad-ended",
    ad?: { preroll?: boolean; contentState?: ContentState },
  ): void;
  blocked(): void;
  error(): void;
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
  const url = new URL(source.url);
  const sdk = window as SDKWindow;
  let closed = false;
  let cleanup: (() => void) | undefined;

  if (source.provider === "rutube") {
    let time = 0;
    let duration = 0;
    let advertising = false;
    let adPending = false;
    let activeAd = false;
    let playRequested = false;
    let contentState: ContentState = "paused";
    const send = (type: string, data = {}) => iframe.contentWindow?.postMessage(JSON.stringify({ type, data }), url.origin);
    const player: Player = {
      play: () => { playRequested = true; send("player:play"); },
      pause: () => { playRequested = false; send("player:pause"); },
      seek: (value) => send("player:setCurrentTime", { time: value }),
      time: () => time, duration: () => duration, volume: (volume) => send("player:setVolume", { volume }),
    };
    function receive(event: MessageEvent) {
      if (event.origin !== url.origin || event.source !== iframe.contentWindow) return;
      try {
        const { type, data } = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
        if (type === "player:ready") events.ready(player);
        if (type === "player:currentTime" && Number.isFinite(data?.time)) time = data.time;
        if (type === "player:durationChange" && Number.isFinite(data?.duration)) duration = data.duration;
        const adStarted = type === "player:adStart" || (type === "player:rollState" && data?.state === "play");
        const adCompleted = type === "player:adEnd" || (type === "player:rollState" && data?.state === "complete");
        if (adStarted || adCompleted) {
          activeAd = adStarted;
          if (!advertising) {
            events.status("advertising", { preroll: String(data?.aformat ?? data?.type ?? "").startsWith("preroll") });
          }
          advertising = true;
        } else if (!activeAd && type === "player:changeState") {
          if (data?.state === "advert" && playRequested && !advertising && !adPending) {
            // Some embeds report an advert state before, or without, adStart.
            adPending = true;
            events.status("ad-pending");
          } else if (data?.state === "playing" || data?.state === "pause" || data?.state === "paused") {
            contentState = data.state === "playing" ? "playing" : "paused";
            if (advertising || adPending) events.status("ad-ended", { contentState });
            else events.status(contentState);
            advertising = false;
            adPending = false;
          } else if (data?.state === "buffering") {
            if (!advertising && !adPending) events.status("buffering");
          } else if (data?.state === "seeked") {
            if (!advertising && !adPending) events.status(contentState);
          }
        }
        if (type === "player:playComplete") events.status("ended");
        if (type === "player:error") events.error();
      } catch { /* An embed can send unrelated messages. */ }
    }
    window.addEventListener("message", receive);
    cleanup = () => window.removeEventListener("message", receive);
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
  iframe.src = url.href;
  mount.append(iframe);
  return () => { closed = true; cleanup?.(); iframe.remove(); };
}
