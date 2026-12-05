"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "@/components/icon";

type Props = {
  label: string;
  options: { id: number; name: string }[];
  value?: number;
  disabled: boolean;
  onSelect: (id: number) => void;
};

export function SeriesMenu({ label, options, value, disabled, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = options.findIndex((option) => option.id === value);
  const expanded = open && !disabled;

  useEffect(() => {
    if (!expanded) return;
    panel.current?.querySelector<HTMLButtonElement>('[aria-checked="true"], button:only-child')?.focus();
    if (selected < 0) panel.current?.querySelector("button")?.focus();
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [expanded, selected]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!expanded) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const items = Array.from(panel.current?.querySelectorAll("button") ?? []);
    const index = items.findIndex((item) => item === document.activeElement);
    const last = items.length - 1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? last
      : event.key === "ArrowDown" ? (index + 1) % items.length : index <= 0 ? last : index - 1;
    event.preventDefault();
    items[next]?.focus();
  }

  return <div className="series-menu" ref={root} onKeyDown={onKeyDown} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button className="series-menu-trigger" type="button" ref={trigger}
      disabled={disabled || options.length === 1} aria-haspopup="menu" aria-expanded={expanded}
      aria-controls={expanded ? id : undefined} onClick={() => setOpen(!expanded)} onKeyDown={(event) => {
        if (!expanded && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
          event.preventDefault();
          setOpen(true);
        }
      }}>
      <span>{label}</span>
      <strong>{options[selected]?.name ?? "Выбрать"}</strong>
      {options.length > 1 && <span className="series-menu-chevron" aria-hidden="true" />}
    </button>
    {expanded && <div className="series-menu-options" id={id} role="menu" aria-label={label} ref={panel}>
      {options.map((option) => <button key={option.id} type="button" role="menuitemradio"
        aria-checked={option.id === value} tabIndex={-1} onClick={() => {
          close();
          if (option.id !== value) onSelect(option.id);
        }}>
        <span>{option.name}</span>
        {option.id === value && <Icon name="CheckIcon" size={16} />}
      </button>)}
    </div>}
  </div>;
}
