"use client";

import { useActionState, useState } from "react";
import { Icon } from "@/components/icon";
import { MediaPicker } from "@/components/media-picker";
import { createRoom } from "./actions";

export function CreateForm() {
  const [error, action, pending] = useActionState(createRoom, "");
  const [source, setSource] = useState("");
  return <form className="create-form" action={action}>
    <label htmlFor="source">Название фильма или ссылка на видео</label>
    <MediaPicker id="source" disabled={pending} onEdit={setSource} onSelect={(url) => { setSource(url); return true; }} />
    <input type="hidden" name="source" value={source} />
    <p className="field-hint">Найдите видео по названию или вставьте ссылку на YouTube, VK Видео, RUTUBE, MP4 или WebM.</p>
    <label htmlFor="title">Название комнаты <span>необязательно</span></label>
    <input name="title" id="title" maxLength={80} placeholder="Вечер кино" />
    {error && <p role="alert" className="error">{error}</p>}
    <button className="button primary" disabled={pending}><Icon name="PlusIcon" /> {pending ? "Создаём комнату…" : "Создать комнату"}</button>
  </form>;
}
