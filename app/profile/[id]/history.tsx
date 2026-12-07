"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { parseSource, providers, type Source } from "@/lib/media";

export type HistoryItem = { key: string; title: string; details: string; source: Source | null };

function HistoryPlayer({ source, title }: { source: Source; title: string }) {
  const mount = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [embed, setEmbed] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (source.provider === "file") return;
    const request = new AbortController();
    let active = true;
    let release: (() => void) | undefined;
    const ready = () => { if (active) setState("ready"); };
    const error = () => { if (active) setState("error"); };
    if (source.provider === "kodik") {
      void fetch(`/api/media/kodik?mode=history&source=${encodeURIComponent(source.url)}`, { signal: request.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("Kodik unavailable");
          const { url } = await response.json();
          const resolved = typeof url === "string" ? parseSource(url) : null;
          if (resolved?.provider !== "kodik") throw new Error("Invalid Kodik player");
          if (active) setEmbed(resolved.url);
        }).catch(error);
    } else {
      void import("@/lib/player").then(({ attachPlayer }) => {
        if (active && mount.current) release = attachPlayer(source, mount.current, { ready, status() {}, blocked() {}, error });
      }).catch(error);
    }
    return () => { active = false; request.abort(); release?.(); };
  }, [source, attempt]);

  useEffect(() => {
    if (state !== "loading") return;
    const timeout = window.setTimeout(() => setState("error"), 22000);
    return () => window.clearTimeout(timeout);
  }, [state, attempt]);
  return <div className="history-player">
    {source.provider === "file" ? <video key={attempt} src={source.url} controls playsInline preload="metadata"
      onLoadedMetadata={() => setState("ready")} onError={() => setState("error")} /> : source.provider === "kodik" ?
      embed && <iframe src={embed} title={title} allow="fullscreen; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="origin"
        onLoad={() => setState("ready")} onError={() => setState("error")} /> : <div className="history-mount" ref={mount} />}
    {state === "loading" && <span role="status">Загружаем плеер…</span>}
    {state === "error" && <div className="history-error">
      <span role="status">Плеер не загрузился</span>
      <button className="button secondary" type="button" onClick={() => {
        setEmbed(""); setState("loading"); setAttempt((value) => value + 1);
      }}>Повторить</button>
    </div>}
  </div>;
}

export function WatchHistory({ items }: { items: HistoryItem[] }) {
  const [open, setOpen] = useState(() => new Set(items.filter((item) => item.source).slice(0, 2).map((item) => item.key)));
  function show(key: string, value: boolean) {
    setOpen((old) => {
      const next = new Set(old);
      if (value) next.add(key);
      else next.delete(key);
      return next;
    });
  }
  return <ul className="profile-history">{items.map((item) => {
    const active = open.has(item.key) && item.source;
    return <li key={item.key}>
      <div className="history-preview" data-provider={item.source?.provider}>
        {active ? <HistoryPlayer source={active} title={item.title} /> : item.source ?
          <button type="button" className="history-play" onClick={() => show(item.key, true)} aria-label={`Открыть плеер «${item.title}»`}>
            <span>{providers[item.source.provider]}</span><i><Icon name="Play" size={22} /></i>
          </button> : <div className="history-play"><span>Плеер недоступен</span><i><Icon name="Play" size={22} /></i></div>}
      </div>
      <div className="history-details">
        <div><strong>{item.title}</strong><small>{item.details}</small></div>
        {active && <button className="icon-button" type="button" onClick={() => show(item.key, false)} aria-label={`Закрыть плеер «${item.title}»`}>
          <Icon name="XIcon" size={15} />
        </button>}
      </div>
    </li>;
  })}</ul>;
}
