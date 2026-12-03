"use client";

import { useActionState } from "react";
import { Icon } from "@/components/icon";
import { createRoom } from "./actions";

export function CreateForm() {
  const [error, action, pending] = useActionState(createRoom, "");
  return <form className="create-form" action={action}>
    <label htmlFor="source">Ссылка на видео</label>
    <div className="field-with-icon"><Icon name="Link2Icon" /><input name="source" id="source" type="url" required maxLength={2048} placeholder="https://…" aria-invalid={Boolean(error)} aria-describedby="source-hint" /></div>
    <p id="source-hint" className="field-hint">YouTube, VK Видео, RUTUBE, MP4 или WebM</p>
    <label htmlFor="title">Название комнаты <span>необязательно</span></label>
    <input name="title" id="title" maxLength={80} placeholder="Вечер кино" />
    {error && <p role="alert" className="error">{error}</p>}
    <button className="button primary" disabled={pending}><Icon name="PlusIcon" /> {pending ? "Создаём комнату…" : "Создать комнату"}</button>
  </form>;
}
