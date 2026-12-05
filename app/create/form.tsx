"use client";

import { useActionState, useState } from "react";
import { Icon } from "@/components/icon";
import { MediaPicker } from "@/components/media-picker";
import { createRoom } from "./actions";

export function CreateForm() {
  const [error, action, pending] = useActionState(createRoom, "");
  const [source, setSource] = useState("");
  const [title, setTitle] = useState("");
  const [media, setMedia] = useState<{ key?: string; kind?: string }>({});
  return <form className="create-form" action={action}>
    <MediaPicker id="source" disabled={pending}
      onEdit={(value) => { setSource(value); setTitle(""); setMedia({}); }}
      onSelect={(url, videoTitle, film) => { setSource(url); setTitle(videoTitle ?? "");
        setMedia({ key: film?.imdb ?? film?.id, kind: film?.kind }); return true; }} />
    <input type="hidden" name="source" value={source} />
    <input type="hidden" name="title" value={title} />
    <input type="hidden" name="kind" value={media.kind ?? ""} />
    <input type="hidden" name="key" value={media.key ?? ""} />
    <p className="field-hint">Введите название для поиска или вставьте ссылку на видео.</p>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="button primary" disabled={pending}><Icon name="PlusIcon" /> {pending ? "Создаём комнату…" : "Создать комнату"}</button>
  </form>;
}
