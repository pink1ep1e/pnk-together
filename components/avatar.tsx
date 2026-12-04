"use client";

import { useState, useSyncExternalStore } from "react";
import type { Person } from "@/lib/room";

let refreshKey = 0;
const listeners = new Set<() => void>();

function refreshAvatars() {
  refreshKey = Date.now();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("focus", refreshAvatars);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("focus", refreshAvatars);
  };
}

export function Avatar({ person, identityOrigin }: { person: Person; identityOrigin: string }) {
  const [unavailable, setUnavailable] = useState("");
  const refresh = useSyncExternalStore(subscribe, () => refreshKey, () => 0);
  const source = new URL(`/api/public/avatar/${encodeURIComponent(person.id)}`, identityOrigin);
  source.searchParams.set("v", "2");
  if (refresh) source.searchParams.set("r", String(refresh));
  const url = source.href;
  return <span className="avatar" aria-hidden="true">
    {Array.from(person.name.trim())[0]?.toUpperCase() || "?"}
    {!person.id.startsWith("guest_") && unavailable !== url && <img src={url} alt="" draggable={false} onError={() => setUnavailable(url)} />}
  </span>;
}
