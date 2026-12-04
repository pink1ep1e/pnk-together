"use client";

import { useActionState, useState } from "react";
import { Icon } from "@/components/icon";
import { MediaPicker } from "@/components/media-picker";
import { createRoom } from "./actions";

export function CreateForm() {
  const [error, action, pending] = useActionState(createRoom, "");
  const [source, setSource] = useState("");
  const [title, setTitle] = useState("");
  return <form className="create-form" action={action}>
    <label htmlFor="source">Название фильма или ссылка на видео</label>
    <MediaPicker id="source" disabled={pending}
      onEdit={(value) => { setSource(value); setTitle(""); }}
      onSelect={(url, videoTitle) => { setSource(url); setTitle(videoTitle ?? ""); return true; }} />
    <input type="hidden" name="source" value={source} />
    <input type="hidden" name="title" value={title} />
    <p className="field-hint">Найдите видео по названию или вставьте ссылку на RUTUBE, Kodik, YouTube, VK Видео, MP4 или WebM.</p>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="button primary" disabled={pending}><Icon name="PlusIcon" /> {pending ? "Создаём комнату…" : "Создать комнату"}</button>
  </form>;
}
