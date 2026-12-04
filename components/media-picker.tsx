"use client";

import { useEffect, useRef, useState } from "react";
import { parseSource, providers, type MediaResult, type Source } from "@/lib/media";
import { Icon } from "./icon";

type Props = {
  id: string;
  disabled?: boolean;
  onSelect: (url: string, title?: string) => boolean | Promise<boolean>;
  onEdit?: (value: string) => void;
};

type SearchResponse = {
  results: MediaResult[];
  catalogs: Source["provider"][];
  unavailable: Source["provider"][];
  error?: string;
};

export function MediaPicker({ id, disabled, onSelect, onEdit }: Props) {
  const [value, setValue] = useState("");
  const [search, setSearch] = useState<SearchResponse | null>(null);
  const [catalog, setCatalog] = useState<Source["provider"] | "all">("all");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const selected = useRef("");
  const request = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const direct = parseSource(value.trim());
  const catalogChoices = [...new Set(search?.results.map(({ source }) => source.provider))];
  useEffect(() => () => request.current?.abort(), []);

  async function pick(url: string, label: string, title?: string) {
    setSaving(true);
    setError("");
    try {
      if (await onSelect(url, title)) {
        selected.current = url;
        setValue(label);
        setSearch(null);
        input.current?.focus();
      }
    } finally { setSaving(false); }
  }

  async function submit() {
    const query = value.trim();
    if (!query || disabled || busy || saving || selected.current) return;
    if (direct) return pick(direct.url, query);
    if (/^(?:[a-z][a-z\d+.-]*:\/\/|www\.)/i.test(query)) {
      setError("Вставьте HTTPS-ссылку на YouTube, VK Видео, RUTUBE, Kodik, MP4 или WebM.");
      return;
    }
    setSearch(null);
    setCatalog("all");
    setError("");
    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await fetch(`/api/media/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
      const result = await response.json() as SearchResponse;
      if (controller.signal.aborted) return;
      if (!response.ok) setError(result.error || "Поиск временно недоступен.");
      else setSearch(result);
    } catch {
      if (!controller.signal.aborted) setError("Поиск временно недоступен.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="media-picker"
    onBlur={(event) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setSearch(null);
    }}
    onKeyDown={(event) => {
      if (event.key === "Escape" && search) {
        event.stopPropagation();
        setSearch(null);
        input.current?.focus();
      }
    }}>
    <div className="media-picker-field id-field">
      <input ref={input} id={id} type="text" aria-label="Название фильма или ссылка на видео" placeholder=" " maxLength={2048}
        autoComplete="off" disabled={saving} value={value}
        onChange={(event) => {
          request.current?.abort();
          setBusy(false);
          setSearch(null);
          setError("");
          selected.current = "";
          setValue(event.target.value);
          onEdit?.(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void submit();
          }
        }} />
      <label htmlFor={id}>Название фильма или ссылка</label>
      <button type="button" className="icon-button" disabled={disabled || busy || saving || !value.trim() || Boolean(selected.current)}
        onClick={() => void submit()} aria-label={direct ? "Загрузить видео" : "Найти видео"} title={direct ? "Загрузить видео" : "Найти видео"}>
        <Icon name={direct ? "Link2Icon" : "SearchIcon"} />
      </button>
    </div>
    {busy && <p className="media-picker-status" role="status">Ищем видео…</p>}
    {error && <p className="media-picker-status error" role="alert">{error}</p>}
    {search && <div className="media-results">
      <p className="media-picker-status" role="status">
        {search.results.length ? "Результаты" : "Ничего не найдено"} · {search.catalogs.filter((site) => !search.unavailable.includes(site)).map((site) => providers[site]).join(", ")}
      </p>
      {!!search.unavailable.length && <p className="media-picker-status">{search.unavailable.map((site) => providers[site]).join(", ")} временно недоступен.</p>}
      {catalogChoices.length > 1 && <div className="media-catalogs" aria-label="Плееры">
        <button type="button" aria-pressed={catalog === "all"} onClick={() => setCatalog("all")}>Все</button>
        {catalogChoices.map((site) => <button key={site} type="button" aria-pressed={catalog === site} onClick={() => setCatalog(site)}>{providers[site]}</button>)}
      </div>}
      <ul aria-label="Найденные видео">
        {search.results.filter(({ source }) => catalog === "all" || source.provider === catalog).map(({ source, title, duration }) => <li key={source.url}>
          <button type="button" onClick={() => void pick(source.url, title, title)} disabled={disabled || saving}>
            <span>{title}</span>
            <small>{providers[source.provider]}{typeof duration === "number" && duration >= 60 ? ` · ${Math.floor(duration / 60)} мин` : ""}</small>
          </button>
        </li>)}
      </ul>
    </div>}
  </div>;
}
