"use client";

import { useState } from "react";
import type { Person } from "@/lib/room";

export function Avatar({ person, identityOrigin }: { person: Person; identityOrigin: string }) {
  const [unavailable, setUnavailable] = useState("");
  const url = new URL(`/api/public/avatar/${encodeURIComponent(person.id)}`, identityOrigin).href;
  return <span className="avatar" aria-hidden="true">
    {Array.from(person.name.trim())[0]?.toUpperCase() || "?"}
    {!person.id.startsWith("guest_") && unavailable !== url && <img src={url} alt="" draggable={false} onError={() => setUnavailable(url)} />}
  </span>;
}
