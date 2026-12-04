"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mediaCatalogs, parseSource, searchableTitle, type CatalogId, type MediaResult } from "@/lib/media";
import { Icon } from "./icon";

type Props = {
  id: string;
  disabled?: boolean;
  onSelect: (url: string, title?: string) => boolean | Promise<boolean>;
  onEdit?: (value: string) => void;
};

type SearchResponse = {
  results: MediaResult[];
  catalogs: CatalogId[];
  unavailable: CatalogId[];
  error?: string;
};
const looksLikeUrl = /^(?:[a-z][a-z\d+.-]*:\/\/|www\.|[\w.-]+\.[a-z]{2,}\/)/i;
const searchDelay = 350;

export function MediaPicker({ id, disabled, onSelect, onEdit }: Props) {
  const [value, setValue] = useState("");
  const [search, setSearch] = useState<SearchResponse | null>(null);
  const [catalog, setCatalog] = useState<CatalogId | "all">("all");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const selected = useRef("");
  const request = useRef<AbortController | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composing = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const direct = parseSource(value.trim());
  const catalogChoices = [...new Set(search?.results.map((result) => result.catalog))];
  const cancelSearch = useCallback(() => {
    if (debounce.current !== null) clearTimeout(debounce.current);
    debounce.current = null;
    request.current?.abort();
    request.current = null;
  }, []);
  useEffect(() => cancelSearch, [cancelSearch]);
  useEffect(() => {
    if (disabled) {
      cancelSearch();
      setBusy(false);
    }
  }, [cancelSearch, disabled]);

  function dismissSearch() {
    cancelSearch();
    setBusy(false);
    setSearch(null);
    setError("");
  }

  async function pick(url: string, label: string, title?: string) {
    cancelSearch();
    setSaving(true);
    setBusy(false);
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

  function queueSearch(next: string) {
    const query = next.trim();
    if (disabled || saving || composing.current || looksLikeUrl.test(query) || !searchableTitle(query)) return;
    debounce.current = setTimeout(() => {
      debounce.current = null;
      void findVideos(query);
    }, searchDelay);
  }

  function submit() {
    const query = value.trim();
    if (!query || disabled || busy || saving || selected.current || composing.current) return;
    if (direct) return void pick(direct.url, query);
    if (looksLikeUrl.test(query)) {
      setError("Вставьте HTTPS-ссылку на YouTube, VK Видео, RUTUBE, Kodik, PeerTube, MP4 или WebM.");
      return;
    }
    if (!searchableTitle(query)) {
      setError("Введите от 3 букв или цифр. Название может содержать до 120 символов.");
      return;
    }
    void findVideos(query);
  }

  async function findVideos(query: string) {
    cancelSearch();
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
      if (!controller.signal.aborted) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  return <div className="media-picker"
    onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) dismissSearch();
    }}
    onKeyDown={(event) => {
      if (event.key === "Escape" && (search || busy || debounce.current !== null)) {
        event.stopPropagation();
        dismissSearch();
        input.current?.focus();
      }
    }}>
    <div className="media-picker-field id-field">
      <input ref={input} id={id} type="text" aria-label="Название фильма или ссылка на видео" placeholder=" " maxLength={2048}
        autoComplete="off" readOnly={saving} value={value}
        onCompositionStart={() => { composing.current = true; dismissSearch(); }}
        onCompositionEnd={(event) => {
          composing.current = false;
          cancelSearch();
          queueSearch(event.currentTarget.value);
        }}
        onChange={(event) => {
          dismissSearch();
          selected.current = "";
          setValue(event.target.value);
          onEdit?.(event.target.value);
          queueSearch(event.target.value);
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
        {search.results.length ? "Результаты" : "Ничего не найдено"}
      </p>
      {!!search.unavailable.length && <p className="media-picker-status">Временно недоступны: {search.unavailable.map((site) => mediaCatalogs[site]).join(", ")}</p>}
      {catalogChoices.length > 1 && <div className="media-catalogs" aria-label="Плееры">
        <button type="button" aria-pressed={catalog === "all"} onClick={() => setCatalog("all")}>Все</button>
        {catalogChoices.map((site) => <button key={site} type="button" aria-pressed={catalog === site} onClick={() => setCatalog(site)}>{mediaCatalogs[site]}</button>)}
      </div>}
      <ul aria-label="Найденные видео">
        {search.results.filter((result) => catalog === "all" || result.catalog === catalog).map(({ source, catalog: site, title, duration }) => <li key={`${site}:${source.url}`}>
          <button type="button" onClick={() => void pick(source.url, title, title)} disabled={disabled || saving}>
            <span>{title}</span>
            <small>{mediaCatalogs[site]}{typeof duration === "number" && duration >= 60 ? ` · ${Math.floor(duration / 60)} мин` : ""}</small>
          </button>
        </li>)}
      </ul>
    </div>}
  </div>;
}
