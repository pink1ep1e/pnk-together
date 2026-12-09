"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import "@/app/chat-emoji-font.css";
import { Avatar } from "@/components/avatar";
import { Icon } from "@/components/icon";
import type { ChatMessage, MessageCommand, MessagePreview, ReactionCommand } from "@/lib/room";

const chatTime = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
const emojis = ["😀", "😂", "🥹", "😍", "😎", "🤔", "😮", "😢", "😭", "😅", "🤯", "🙈", "👍", "👏", "🙌", "❤️", "🔥", "🍿"];
const emojiSet = new Set(emojis);
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const emojiCharacter = /\p{Emoji_Presentation}|\uFE0F|\u20E3/u;
const maxLength = 1000;

function Emoji({ value }: { value: string }) {
  const code = Array.from(value, (character) => character.codePointAt(0)!.toString(16)).join("-");
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="chat-emoji" src={`/chat-emoji-ios/${code}.webp`} alt={value} draggable={false} />;
}

function ChatText({ text, nativeEmoji }: { text: string; nativeEmoji: boolean }) {
  if (nativeEmoji) return text;
  const parts = [];
  let start = 0;
  for (const { segment, index } of graphemes.segment(text)) {
    const emoji = segment === "❤" ? "❤️" : segment;
    if (!emojiSet.has(emoji) && !emojiCharacter.test(segment)) continue;
    parts.push(text.slice(start, index), emojiSet.has(emoji) ? <Emoji key={index} value={emoji} /> :
      <span className="chat-emoji-font" key={index}>{segment}</span>);
    start = index + segment.length;
  }
  parts.push(text.slice(start));
  return parts;
}

function Quote({ message, nativeEmoji }: { message: MessagePreview; nativeEmoji: boolean }) {
  return <div className="chat-quote"><strong>{message.author.name}</strong><span><ChatText text={message.text} nativeEmoji={nativeEmoji} /></span></div>;
}

export function RoomChat({ active, messages, userId, identityOrigin, online, onSend, onReaction }: {
  active: boolean;
  messages: ChatMessage[];
  userId: string;
  identityOrigin: string;
  online: boolean;
  onSend: (message: MessageCommand) => Promise<boolean>;
  onReaction: (reaction: ReactionCommand) => Promise<boolean>;
}) {
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const emojiPicker = useRef<HTMLDivElement>(null);
  const emojiTrigger = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [reply, setReply] = useState<MessagePreview | null>(null);
  const [showEmojis, setShowEmojis] = useState(false);
  const [nativeEmoji, setNativeEmoji] = useState(false);
  const [pulse, setPulse] = useState<{ messageId: string; token: number } | null>(null);
  const nextPulse = useRef(0);
  const pendingReactions = useRef(new Set<string>());
  const lastMessageId = messages.at(-1)?.id;

  useEffect(() => {
    setNativeEmoji(/Mac|iPhone|iPad|iPod/.test(navigator.platform));
  }, []);

  useEffect(() => {
    if (active && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [active, lastMessageId]);

  async function react(messageId: string, active: boolean) {
    if (!online || pendingReactions.current.has(messageId)) return;
    pendingReactions.current.add(messageId);
    const token = ++nextPulse.current;
    if (active) setPulse({ messageId, token });
    try {
      if (!await onReaction({ messageId, active })) setPulse((value) => value?.token === token ? null : value);
    } finally {
      pendingReactions.current.delete(messageId);
    }
  }

  useEffect(() => {
    if (!showEmojis) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !emojiPicker.current?.contains(event.target)) setShowEmojis(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [showEmojis]);

  function addEmoji(emoji: string) {
    const field = input.current;
    if (!field) return;
    const { selectionStart, selectionEnd, value } = field;
    const next = value.slice(0, selectionStart) + emoji + value.slice(selectionEnd);
    if (next.length > maxLength) return;
    setDraft(next);
    setShowEmojis(false);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(selectionStart + emoji.length, selectionStart + emoji.length);
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !online || sending) return;
    setSending(true);
    try {
      if (await onSend({ text, replyToId: reply?.id })) {
        setDraft((current) => current === draft ? "" : current);
        setReply((current) => current === reply ? null : current);
      }
    } finally {
      setSending(false);
    }
  }

  return <div className="room-chat" hidden={!active}>
    <div className="chat-log" ref={log} role="log" aria-label="Сообщения">
      {!messages.length && <div className="chat-empty"><Icon name="MessageIcon" size={27} /><p>В чате пока тихо</p><span>Напишите первое сообщение.</span></div>}
      {messages.map((item, index) => {
        const own = item.author.id === userId;
        const startsGroup = messages[index - 1]?.author.id !== item.author.id;
        const endsGroup = messages[index + 1]?.author.id !== item.author.id;
        const reactions = item.reactions ?? [];
        const reacted = reactions.some(({ id }) => id === userId);
        return <div className={own ? "chat-message own-message" : "chat-message"} key={item.id}>
          <div className="chat-avatar">
            {endsGroup && (item.author.id.startsWith("guest_") ? <Avatar person={item.author} identityOrigin={identityOrigin} /> :
              <a href={`/profile/${encodeURIComponent(item.author.id)}`} target="_blank" rel="noopener noreferrer" aria-label={`Профиль ${item.author.name}`}>
                <Avatar person={item.author} identityOrigin={identityOrigin} />
              </a>)}
          </div>
          <div className="chat-bubble" tabIndex={0} aria-keyshortcuts="Space"
            onMouseDown={(event) => {
              if (event.button === 0 && event.detail > 1 && !(event.target instanceof Element && event.target.closest("a, button"))) {
                event.preventDefault();
              }
            }}
            onDoubleClick={(event) => {
              if (event.target instanceof Element && event.target.closest("a, button")) return;
              event.preventDefault();
              const selection = window.getSelection();
              if (selection?.anchorNode && event.currentTarget.contains(selection.anchorNode)) selection.removeAllRanges();
              if (!reacted) void react(item.id, true);
            }}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget || event.key !== " ") return;
              event.preventDefault();
              if (!event.repeat) void react(item.id, !reacted);
            }}>
            {startsGroup && (item.author.id.startsWith("guest_") ? <span className="chat-name">{item.author.name}</span> :
              <a className="chat-name" href={`/profile/${encodeURIComponent(item.author.id)}`} target="_blank" rel="noopener noreferrer">{item.author.name}</a>)}
            {item.replyTo && <Quote message={item.replyTo} nativeEmoji={nativeEmoji} />}
            <p><ChatText text={item.text} nativeEmoji={nativeEmoji} /></p>
            <div className="chat-message-meta">
              {pulse?.messageId === item.id && <span className="chat-heart-pulse" key={pulse.token} aria-hidden="true"
                onAnimationEnd={() => setPulse((value) => value?.token === pulse.token ? null : value)}>
                <Emoji value="❤️" />
              </span>}
              {reactions.length > 0 && <button type="button" className="chat-reaction"
                aria-pressed={reacted} disabled={!online} aria-label={`Реакция «Сердце», ${reactions.length}`}
                title={reactions.map(({ name }) => name).join(", ")}
                onClick={() => void react(item.id, !reacted)}>
                <Emoji value="❤️" />
                {reactions.slice(0, 3).map((person) => <Avatar key={person.id} person={person} identityOrigin={identityOrigin} />)}
                {reactions.length > 3 && <span>+{reactions.length - 3}</span>}
              </button>}
              <time dateTime={item.createdAt}>{chatTime.format(new Date(item.createdAt))}</time>
            </div>
          </div>
          <button type="button" className="chat-reply" aria-label={`Ответить на сообщение от ${item.author.name}`} title="Ответить" onClick={() => {
            setReply(item);
            input.current?.focus();
          }}><Icon name="Reply" size={16} /></button>
        </div>;
      })}
    </div>
    <form className="chat-compose" onSubmit={submit}>
      {reply && <div className="chat-reply-preview">
        <Quote message={reply} nativeEmoji={nativeEmoji} />
        <button type="button" className="chat-tool" aria-label="Отменить ответ" onClick={() => {
          setReply(null);
          input.current?.focus();
        }}><Icon name="XIcon" size={16} /></button>
      </div>}
      <textarea className={nativeEmoji ? undefined : "chat-draft-emoji"} ref={input} rows={1} aria-label="Сообщение" placeholder="Написать сообщение…" maxLength={maxLength}
        value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }} />
      <div className="chat-compose-actions">
        <div className="chat-emoji-picker" ref={emojiPicker} onKeyDown={(event) => {
          if (event.key === "Escape" && showEmojis) {
            setShowEmojis(false);
            emojiTrigger.current?.focus();
          }
        }}>
          <button ref={emojiTrigger} type="button" className="chat-tool" aria-label="Эмодзи" aria-expanded={showEmojis}
            onClick={() => setShowEmojis((open) => !open)}><Icon name="Smile" size={20} /></button>
          {showEmojis && <div className="chat-emojis" role="group" aria-label="Выбрать эмодзи">
            {emojis.map((emoji) => <button key={emoji} type="button" aria-label={emoji} onClick={() => addEmoji(emoji)}>
              {nativeEmoji ? emoji : <Emoji value={emoji} />}
            </button>)}
          </div>}
        </div>
        <button type="submit" className="chat-send" aria-label="Отправить" title="Отправить" disabled={!draft.trim() || !online || sending}>
          <Icon name="ArrowUpIcon" size={17} />
        </button>
      </div>
    </form>
  </div>;
}
