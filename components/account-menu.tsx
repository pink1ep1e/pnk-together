"use client";

import { useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { AccountPerson } from "@/lib/room";
import { Avatar } from "./avatar";
import { Icon } from "./icon";

export function AccountMenu({ user, identityOrigin }: { user: AccountPerson; identityOrigin: string }) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const pathname = usePathname();
  const switchAccount = new URLSearchParams({ mode: "add", next: pathname });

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
    {open && <><div className="account-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />
    <div id={panelId} className="account-panel" aria-label="Аккаунт PNK ID">
      <div className="account-profile">
        <Avatar person={user} identityOrigin={identityOrigin} />
        <div><strong>{user.name}</strong>{(user.email || user.isGuest) && <span>{user.email || "Гость"}</span>}</div>
      </div>
      <div className="account-actions">
        <a className="account-action" href={`/api/auth/start?${user.isGuest ? new URLSearchParams({ next: pathname }) : switchAccount}`}><i><Icon name="PlusIcon" /></i> {user.isGuest ? "Войти через PNK ID" : "Добавить аккаунт"}</a>
        {!user.isGuest && <form action="/api/auth/logout" method="post"><button className="account-action"><i><Icon name="LogOutIcon" /></i> Выйти из Together</button></form>}
      </div>
      {!user.isGuest && <a className="account-action account-manage" href={new URL("/cabinet", identityOrigin).href}><Icon name="SettingsIcon" /> Управление аккаунтом</a>}
      <div className="account-links">
        <a href={new URL("/legal/privacy", identityOrigin).href}>Конфиденциальность</a>
        <span aria-hidden="true">·</span>
        <a href={new URL("/legal/terms", identityOrigin).href}>Условия</a>
      </div>
    </div></>}
  </div>;
}
