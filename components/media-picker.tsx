"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { mediaCatalogs, parseSource, searchableTitle, type CatalogId, type FilmResult, type MediaResult, type PartnerPlayer } from "@/lib/media";
import { Icon } from "./icon";

type Props = {
  id: string;
  disabled?: boolean;
  onSelect: (url: string, title?: string, film?: FilmResult) => boolean | Promise<boolean>;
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
const filmCatalogs = ["turbo", "alloha", "vibix", "vk", "rutube"] as const;
const words = (value: string) => value.toLocaleLowerCase("ru").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function MediaPicker({ id, disabled, onSelect, onEdit }: Props) {
  const [value, setValue] = useState("");
  const [search, setSearch] = useState<SearchResponse | null>(null);
  const [titles, setTitles] = useState<FilmResult[]>([]);
  const [film, setFilm] = useState<FilmResult | null>(null);
  const [view, setView] = useState<"films" | "videos" | null>(null);
  const [catalog, setCatalog] = useState<CatalogId | "all">("all");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const selected = useRef("");
  const request = useRef<AbortController | null>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composing = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const direct = parseSource(value.trim());
  const catalogChoices = [...new Set(search?.results.map((result) => result.catalog))];
  const activeView = view ?? (titles.length ? "films" : "videos");
  const titleImage = (title: FilmResult) => {
    if (title.poster) return title.poster;
    const name = ` ${words(title.title)} `;
    const duplicates = titles.some((other) => other.id !== title.id && words(other.title) === words(title.title));
    return search?.results.find((video) => {
      const label = ` ${words(video.title)} `;
      return video.thumbnail && label.includes(name) && (!duplicates || title.year && label.includes(` ${title.year} `));
    })?.thumbnail;
  };
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [activeView, film, catalog]);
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
    setTitles([]);
    setFilm(null);
    setView(null);
    setError("");
  }

  async function pick(url: string, label: string, title?: string, details?: FilmResult) {
    cancelSearch();
    setSaving(true);
    setBusy(false);
    setError("");
    try {
      if (await onSelect(url, title, details)) {
        selected.current = url;
        setValue(label);
        setSearch(null);
        setTitles([]);
        setFilm(null);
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

  async function findVideos(query: string, title?: FilmResult) {
    cancelSearch();
    setSearch(null);
    setTitles([]);
    setFilm(title ?? null);
    setCatalog("all");
    setView(null);
    setError("");
    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      const lookup = title ? Promise.resolve() : fetch(`/api/media/titles?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) return;
          const result = await response.json() as { titles: FilmResult[] };
          if (!controller.signal.aborted) setTitles(result.titles);
        }).catch(() => {});
      const videos = fetch(`/api/media/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then(async (response) => {
          const result = await response.json() as SearchResponse;
          if (controller.signal.aborted) return;
          if (!response.ok) setError(result.error || "Поиск видео временно недоступен.");
          else setSearch(result);
        }).catch(() => { if (!controller.signal.aborted) setError("Поиск видео временно недоступен."); });
      await Promise.all([lookup, videos]);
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
      if (event.key === "Escape" && (search || titles.length || film || busy || debounce.current !== null)) {
        event.stopPropagation();
        dismissSearch();
        input.current?.focus();
      }
    }}>
    <div className="media-picker-field id-field">
      <input ref={input} id={id} type="text" aria-label="Название фильма или ссылка на видео" placeholder=" " maxLength={2048}
        autoComplete="off" disabled={disabled} readOnly={saving} value={value}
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
          if (event.key === "ArrowDown" && scroll.current) {
            const first = scroll.current.querySelector<HTMLButtonElement>("[data-media-result]:not(:disabled)");
            if (first) { event.preventDefault(); first.focus(); }
          }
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
    {(busy || error || search || titles.length > 0 || film) && <div className="media-results">
      {!film && <div className="media-result-tabs" role="group" aria-label="Тип результатов">
        <button type="button" aria-pressed={activeView === "films"} onClick={() => setView("films")}>Фильмы и сериалы</button>
        <button type="button" aria-pressed={activeView === "videos"} onClick={() => setView("videos")}>Видео</button>
      </div>}
      {film && <div className="media-film-heading">
        <button type="button" className="icon-button media-back" aria-label="Назад к фильмам" onClick={() => {
          input.current?.focus();
          void findVideos(value.trim());
        }}><Icon name="ArrowRightIcon" /></button>
        <div><strong>{film.title}</strong><small>{film.year ? `${film.year} · ` : ""}{film.kind === "series" ? "Сериал" : "Фильм"}</small></div>
      </div>}
      <div className="media-search-scroll" ref={scroll}>
      {!film && activeView === "films" && (titles.length > 0 ? <>
        <ul className="media-title-list" aria-label="Фильмы и сериалы">
          {titles.map((title) => {
            const poster = titleImage(title);
            return <li key={title.id}>
            <button type="button" className="media-title" data-media-result disabled={disabled || saving}
              onClick={() => {
                input.current?.focus();
                void findVideos(`${title.title}${title.year ? ` ${title.year}` : ""}`, title);
              }}>
              <span className="media-poster">
                <Icon name="Play" size={20} />
                {poster && <img key={poster} src={poster} alt="" loading="lazy"
                  onError={(event) => { event.currentTarget.hidden = true; }} />}
                {title.rating && <span className="media-rating">{title.rating.toFixed(1)}</span>}
              </span>
              <span><strong>{title.title}</strong><small>{title.year ? `${title.year} · ` : ""}{title.kind === "series" ? "Сериал" : "Фильм"}</small></span>
              <Icon name="ArrowRightIcon" size={15} />
            </button>
          </li>;
          })}
        </ul>
        <p className="media-title-credit"><a href="https://www.wikidata.org/" target="_blank" rel="noreferrer">Wikidata</a> · <a href="https://www.tvmaze.com/" target="_blank" rel="noreferrer">TVmaze</a></p>
      </> : <p className="media-picker-status" role="status">{busy ? "Ищем фильмы и сериалы…" : error || "Фильмы и сериалы не найдены."}</p>)}
      {film && <>
        <p className="media-picker-status">Выберите источник</p>
        <ul className="media-film-sources" aria-label="Источники фильма">
          {filmCatalogs.map((site) => {
            const embed = film.players[site as PartnerPlayer];
            const found = catalogChoices.includes(site);
            const available = Boolean(embed || found);
            const supportedSearch = site === "rutube" || site === "vk";
            return <li key={site}>
              <button type="button" data-media-result aria-pressed={catalog === site} disabled={disabled || saving || !available} onClick={() => {
                if (embed) void pick(embed, film.title, film.title, film);
                else setCatalog(site);
              }}>
                <span>{mediaCatalogs[site]}</span>
                {!available && <small>{supportedSearch && busy ? "Ищем…" : supportedSearch && search?.catalogs.includes(site)
                  ? search.unavailable.includes(site) ? "Временно недоступен" : "Нет результатов" : "Требуется подключение"}</small>}
              </button>
            </li>;
          })}
        </ul>
      </>}
      {(film || activeView === "videos") && <>
      {busy && !search && <p className="media-picker-status" role="status">Ищем видео…</p>}
      {error && <p className="media-picker-status error" role="alert">{error}</p>}
      {search && !search.results.length && <p className="media-picker-status" role="status">Ничего не найдено.</p>}
      {!!search?.unavailable.length && !film && <p className="media-picker-status">Временно недоступны: {search.unavailable.map((site) => mediaCatalogs[site]).join(", ")}</p>}
      {search && catalogChoices.length > 1 && <div className="media-catalogs" aria-label="Плееры">
        <button type="button" aria-pressed={catalog === "all"} onClick={() => setCatalog("all")}>Все</button>
        {catalogChoices.map((site) => <button key={site} type="button" aria-pressed={catalog === site} onClick={() => setCatalog(site)}>{mediaCatalogs[site]}</button>)}
      </div>}
      {search && <ul aria-label="Найденные видео">
        {search.results.filter((result) => catalog === "all" || result.catalog === catalog).map(({ source, catalog: site, title, duration }) => <li key={`${site}:${source.url}`}>
          <button type="button" className="media-video" data-media-result onClick={() => {
            const details = film && title.toLocaleLowerCase("ru").includes(film.title.toLocaleLowerCase("ru")) ? film : undefined;
            void pick(source.url, title, title, details);
          }} disabled={disabled || saving}>
            <span className="media-video-icon"><Icon name="Play" size={16} /></span>
            <span><strong>{title}</strong><small>{mediaCatalogs[site]}{typeof duration === "number" && duration >= 60 ? ` · ${Math.floor(duration / 60)} мин` : ""}</small></span>
            <Icon name="ArrowRightIcon" size={15} />
          </button>
        </li>)}
      </ul>}
      </>}
      </div>
    </div>}
  </div>;
}
