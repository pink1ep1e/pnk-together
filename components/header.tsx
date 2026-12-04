import type { ReactNode } from "react";
import { Brand } from "./brand";
import { Icon } from "./icon";
import { loginHref } from "@/lib/config";
import type { Person } from "@/lib/room";

export function Header({ user, next, landing = false, roomTitle, roomTools }: { user: Person | null; next?: string; landing?: boolean; roomTitle?: string; roomTools?: ReactNode }) {
  return <header className={`site-header${landing ? " site-header-landing nav" : ""}${roomTitle ? " site-header-room" : ""}`}>
    <a className="skip" href="#main">К содержимому</a>
    <div className="header-inner wrap">
      <Brand />
      {roomTitle && <h1 className="header-room-title" title={roomTitle}>{roomTitle}</h1>}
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
