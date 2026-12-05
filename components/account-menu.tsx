"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { LinkedAccount } from "@/lib/account-link";
import type { AccountPerson } from "@/lib/room";
import { Avatar } from "./avatar";
import { Icon } from "./icon";

export function AccountMenu({ user, identityOrigin }: { user: AccountPerson; identityOrigin: string }) {
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<LinkedAccount[]>([]);
  const [linked, setLinked] = useState(false);
  const [needsSync, setNeedsSync] = useState(false);
  const [accountRevision, setAccountRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<Window | null>(null);
  const panelId = useId();
  const pathname = usePathname();
  const router = useRouter();
  const switchAccount = new URLSearchParams({ mode: "add", next: pathname });
  const email = user.email ?? accounts.find(({ id }) => id === user.id)?.email;
  const otherAccounts = accounts.filter(({ id }) => id !== user.id);

  useEffect(() => {
    const url = new URL(window.location.href);
    const state = url.searchParams.get("accountMenu");
    if (!state) return;
    if (state === "unavailable") setNotice("Не удалось связаться с PNK Mail. Попробуйте ещё раз.");
    url.searchParams.delete("accountMenu");
    window.history.replaceState(window.history.state, "", url);
    setOpen(true);
  }, []);

  useEffect(() => {
    function finish(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== popup.current || event.data?.type !== "together-account") return;
      popup.current = null;
      if (event.data.success === true) {
        setAccountRevision((value) => value + 1);
        router.refresh();
      } else setNotice("Не удалось связаться с PNK Mail. Попробуйте ещё раз.");
    }
    async function checkSession() {
      if (!popup.current) return;
      try {
        const response = await fetch("/api/auth/accounts", { cache: "no-store" });
        const { userId } = await response.json() as { userId?: string };
        if (userId && userId !== user.id) { popup.current = null; router.refresh(); }
      } catch { /* The callback may still be in progress. */ }
    }
    window.addEventListener("message", finish);
    window.addEventListener("focus", checkSession);
    return () => {
      window.removeEventListener("message", finish);
      window.removeEventListener("focus", checkSession);
    };
  }, [router, user.id]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch("/api/auth/accounts", { signal: controller.signal }).then(async (res) => {
      if (!res.ok) return;
      const data = await res.json() as { accounts: LinkedAccount[]; linked?: boolean; needsSync?: boolean };
      if (controller.signal.aborted) return;
      setAccounts(data.accounts);
      setLinked(Boolean(data.linked));
      setNeedsSync(Boolean(data.needsSync));
    }).catch(() => {});
    return () => controller.abort();
  }, [open, user.id, accountRevision]);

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

  function openAccountWindow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = `together-account-${crypto.randomUUID()}`;
    const opened = window.open("about:blank", target, "popup,width=560,height=680");
    if (!opened) { setNotice("Разрешите всплывающие окна для переключения аккаунта."); return; }
    popup.current?.close();
    popup.current = opened;
    setNotice("");
    event.currentTarget.target = target;
    event.currentTarget.submit();
  }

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
        <div><strong>{user.name}</strong>{(email || user.isGuest) && <span>{email || "Гость"}</span>}</div>
      </div>
      <div className="account-actions">
        {!!otherAccounts.length && <div className="account-list">
          {otherAccounts.map((account) => <form action="/api/auth/accounts" method="post" key={account.id} onSubmit={openAccountWindow}>
            <input type="hidden" name="next" value={pathname} />
            <input type="hidden" name="accountId" value={account.id} />
            <input type="hidden" name="popup" value="1" />
            <button type="submit" className="account-action account-option">
              <Avatar person={account} identityOrigin={identityOrigin} />
              <span><strong>{account.name}</strong><small>{account.email}</small></span>
            </button>
          </form>)}
        </div>}
        {linked && needsSync && <form action="/api/auth/accounts" method="get" onSubmit={openAccountWindow}>
          <input type="hidden" name="next" value={pathname} />
          <input type="hidden" name="popup" value="1" />
          <input type="hidden" name="sync" value="1" />
          <button type="submit" className="account-action"><i><Icon name="RefreshCwIcon" /></i> Обновить список аккаунтов</button>
        </form>}
        {linked && !user.isGuest ? <form action="/api/auth/accounts" method="post">
          <input type="hidden" name="next" value={pathname} />
          <input type="hidden" name="action" value="add" />
          <button type="submit" className="account-action"><i><Icon name="PlusIcon" /></i> Добавить аккаунт</button>
        </form> : <a className="account-action" href={`/api/auth/start?${user.isGuest ? new URLSearchParams({ next: pathname }) : switchAccount}`}><i><Icon name="PlusIcon" /></i> {user.isGuest ? "Войти через PNK ID" : "Добавить аккаунт"}</a>}
        {Boolean(accounts.length) ? <form action="/api/auth/accounts" method="post">
          <input type="hidden" name="next" value={pathname} />
          <input type="hidden" name="action" value="logout" />
          <button type="submit" className="account-action"><i><Icon name="LogOutIcon" /></i> Выйти из всех аккаунтов</button>
        </form> : !user.isGuest && <form action="/api/auth/logout" method="post"><button type="submit" className="account-action"><i><Icon name="LogOutIcon" /></i> Выйти из Together</button></form>}
      </div>
      {notice && <p className="account-notice" role="status">{notice}</p>}
      {!user.isGuest && <a className="account-action account-manage" href={new URL("/cabinet", identityOrigin).href}><Icon name="SettingsIcon" /> Управление аккаунтом</a>}
      <div className="account-links">
        <a href={new URL("/legal/privacy", identityOrigin).href}>Конфиденциальность</a>
        <span aria-hidden="true">·</span>
        <a href={new URL("/legal/terms", identityOrigin).href}>Условия</a>
      </div>
    </div></>}
  </div>;
}
