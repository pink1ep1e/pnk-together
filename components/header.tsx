import type { ReactNode } from "react";
import { Brand } from "./brand";
import { Icon } from "./icon";
import { loginHref } from "@/lib/config";
import type { Person } from "@/lib/room";

export function Header({ user, next, landing = false, room = false, roomTools }: { user: Person | null; next?: string; landing?: boolean; room?: boolean; roomTools?: ReactNode }) {
  return <header className={`site-header${landing ? " site-header-landing nav" : ""}${room ? " site-header-room" : ""}`}>
    <a className="skip" href="#main">К содержимому</a>
    <div className="header-inner wrap">
      <Brand iconOnly={room} />
      {roomTools}
      {landing && <nav aria-label="Навигация"><a href="#how">Как это работает</a></nav>}
      {user ? <div className="account">
        <span className="avatar">{user.name[0]?.toUpperCase()}</span>
        <span className="account-name">{user.name}</span>
        <form action="/api/auth/logout" method="post"><button className="icon-button" aria-label="Выйти" title="Выйти"><Icon name="LogOutIcon" /></button></form>
      </div> : <a className="button header-login" href={loginHref(next)}><Icon name="LoginIcon" size={16} /><span>Войти</span></a>}
    </div>
  </header>;
}
