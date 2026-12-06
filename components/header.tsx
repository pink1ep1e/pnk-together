import type { ReactNode } from "react";
import { Brand } from "./brand";
import { Icon } from "./icon";
import { AccountMenu } from "./account-menu";
import { loginHref } from "@/lib/config";
import type { AccountPerson } from "@/lib/room";

export function Header({ user, identityOrigin, next, landing = false, room = false, profile = false, roomTools }: { user: AccountPerson | null; identityOrigin: string; next?: string; landing?: boolean; room?: boolean; profile?: boolean; roomTools?: ReactNode }) {
  return <header className={`site-header${landing ? " site-header-landing nav" : ""}${room ? " site-header-room" : ""}${profile ? " site-header-profile" : ""}`}>
    <a className="skip" href="#main">К содержимому</a>
    <div className="header-inner wrap">
      <Brand iconOnly={room || profile} />
      {roomTools}
      {landing && <nav aria-label="Навигация"><a href="#how">Как это работает</a></nav>}
      {user ? <AccountMenu user={user} identityOrigin={identityOrigin} /> : <a className="button header-login" href={loginHref(next)}><Icon name="LoginIcon" size={16} /><span>Войти</span></a>}
    </div>
  </header>;
}
