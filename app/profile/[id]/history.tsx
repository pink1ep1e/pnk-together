"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { providers, type Source } from "@/lib/media";

export type HistoryItem = { key: string; title: string; details: string; source: Source | null };

function HistoryPlayer({ source }: { source: Source }) {
  const mount = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (source.provider === "file") return;
    let active = true;
    let release: (() => void) | undefined;
    const error = () => { if (active) setUnavailable(true); };
    void import("@/lib/player").then(({ attachPlayer }) => {
      if (active && mount.current) release = attachPlayer(source, mount.current, {
        ready() {}, status() {}, blocked() {}, error,
      });
    }).catch(error);
    return () => { active = false; release?.(); };
  }, [source]);

  return <div className="history-player">
    {source.provider === "file" ? <video src={source.url} controls playsInline preload="metadata"
      onError={() => setUnavailable(true)} /> : <div ref={mount} />}
    {unavailable && <span role="status">Плеер недоступен</span>}
  </div>;
}

export function WatchHistory({ items }: { items: HistoryItem[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return <ul className="profile-history">{items.map((item) => {
    const active = open === item.key && item.source;
    return <li key={item.key}>
      <div className="history-preview" data-provider={item.source?.provider}>
        {active ? <HistoryPlayer source={active} /> : item.source ?
          <button type="button" className="history-play" onClick={() => setOpen(item.key)} aria-label={`Открыть плеер «${item.title}»`}>
            <span>{providers[item.source.provider]}</span><i><Icon name="Play" size={22} /></i>
          </button> : <div className="history-play"><span>Плеер недоступен</span><i><Icon name="Play" size={22} /></i></div>}
      </div>
      <div className="history-details">
        <div><strong>{item.title}</strong><small>{item.details}</small></div>
        {active && <button className="icon-button" type="button" onClick={() => setOpen(null)} aria-label="Закрыть плеер">
          <Icon name="XIcon" size={15} />
        </button>}
      </div>
    </li>;
  })}</ul>;
}
