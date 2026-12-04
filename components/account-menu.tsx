"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Person } from "@/lib/room";
import { Avatar } from "./avatar";
import { Icon } from "./icon";

export function AccountMenu({ user, identityOrigin }: { user: Person; identityOrigin: string }) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return <div ref={container} className="account">
    <button ref={trigger} className="account-trigger" type="button" aria-label="Аккаунт" aria-expanded={open} aria-controls={panelId}
      onClick={() => setOpen((value) => !value)}>
      <Avatar person={user} identityOrigin={identityOrigin} />
      <span className="account-name">{user.name}</span>
    </button>
    {open && <div id={panelId} className="account-panel">
      <div className="account-profile">
        <Avatar person={user} identityOrigin={identityOrigin} />
        <div><strong>{user.name}</strong><span>PNK ID</span></div>
      </div>
      <a className="account-action" href={new URL("/cabinet", identityOrigin).href}><Icon name="SettingsIcon" /> Управлять PNK ID</a>
      <form action="/api/auth/logout" method="post"><button className="account-action"><Icon name="LogOutIcon" /> Выйти из Together</button></form>
    </div>}
  </div>;
}
