"use client";

import { useEffect, useRef, useState } from "react";
import type { RoomPerson } from "@/lib/room";
import { Icon } from "./icon";
import { Avatar } from "./avatar";

type Props = {
  people: RoomPerson[];
  identityOrigin: string;
  viewingStatus: (person: RoomPerson) => { time: string; advertising: boolean };
  copied: boolean;
  onInvite: () => void;
  onOpenSettings: () => void;
};

export function RoomAttendees({ people, identityOrigin, viewingStatus, copied, onInvite, onOpenSettings }: Props) {
  const rail = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState(3);

  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(node);
      const size = parseFloat(style.getPropertyValue("--attendee-size"));
      const gap = parseFloat(style.columnGap) || 0;
      setSlots(Math.max(1, Math.floor((node.clientWidth + gap) / (size + gap))));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const shown = people.length <= slots ? people.length : slots - 1;
  const rest = people.length - shown;
  return <div className="room-attendees">
    <button type="button" className="icon-button invite-button" aria-label={copied ? "Ссылка скопирована" : "Пригласить"} title={copied ? "Ссылка скопирована" : "Пригласить"} onClick={onInvite}>
      <Icon name={copied ? "CheckIcon" : "PlusIcon"} size={21} />
    </button>
    <span className="visually-hidden" role="status">{copied && "Ссылка скопирована"}</span>
    <div ref={rail} className="room-attendee-list" aria-label="Участники онлайн">
      {people.slice(0, shown).map((person) => {
        const { time, advertising } = viewingStatus(person);
        const label = `${person.name}, ${time}${advertising ? ", реклама" : ""}`;
        return <button type="button" className="room-attendee" key={person.id}
          aria-label={label} title={label} onClick={onOpenSettings}>
          <Avatar person={person} identityOrigin={identityOrigin} />
          <span className="room-attendee-time" data-advertising={advertising}>{time}</span>
        </button>;
      })}
      {!!rest && <button type="button" className="room-attendee room-attendee-more"
        aria-label={`Все участники: ${people.length}`} onClick={onOpenSettings}>+{rest}</button>}
    </div>
  </div>;
}
