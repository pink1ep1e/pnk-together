import { redirect } from "next/navigation";
import { canAutoSignIn, currentUser } from "@/lib/auth";
import { Header } from "@/components/header";
import { Icon } from "@/components/icon";
import { idOrigin, loginHref } from "@/lib/config";

const steps = [
  { icon: "Link2Icon", title: "Добавьте видео", text: "Вставьте ссылку с YouTube, VK Видео или RUTUBE." },
  { icon: "UsersIcon", title: "Позовите друзей", text: "Отправьте ссылку на комнату. Друзья смогут зайти как гости." },
  { icon: "MessageIcon", title: "Смотрите вместе", text: "Воспроизведение синхронизируется у участников. Обсуждайте видео в чате." },
] as const;

function RoomPreview() {
  return <div className="preview app-frame hero__media" data-ui aria-hidden="true">
    <div className="preview-top">
      <span className="preview-room"><span className="preview-lock"><Icon name="LockIcon" size={13} /></span> Вечер кино</span>
      <span className="preview-invite"><Icon name="Link2Icon" size={12} /> Пригласить</span>
    </div>
    <div className="preview-grid">
      <div className="preview-video">
        <div className="preview-frame">
          <div className="preview-play"><Icon name="Play" size={23} /></div>
          <div className="preview-progress"><span /></div>
        </div>
        <div className="preview-controls"><Icon name="Pause" size={13} /><span>24:18 / 1:32:06</span><Icon name="Maximize2Icon" size={13} /></div>
      </div>
      <div className="preview-chat">
        <div className="preview-chat-title">Чат <span>3 онлайн</span></div>
        <div className="preview-msg"><span>А</span><div><b>Аня</b><br />Я уже здесь 🍿</div></div>
        <div className="preview-msg"><span>М</span><div><b>Макс</b><br />Запускаем?</div></div>
        <div className="preview-input">Сообщение <Icon name="SendIcon" size={12} /></div>
      </div>
    </div>
  </div>;
}

export default async function Landing({ searchParams }: { searchParams: Promise<{ auth?: string }> }) {
  const [user, { auth }] = await Promise.all([currentUser(), searchParams]);
  if (!user && !auth && await canAutoSignIn()) redirect(loginHref("/", true));
  const createHref = user && !user.isGuest ? "/create" : loginHref("/create");
  return <>
    <Header user={user} identityOrigin={idOrigin} landing />
    <main id="main">
      <section className="hero" data-enter>
        <div className="wrap hero-grid">
          <div className="hero-copy hero-text">
            <h1>Смотрите<br />вместе</h1>
            <p>Кино, сериалы и видео в одной комнате. Добавьте ссылку с одного из 3 видеосервисов и позовите друзей.</p>
            {auth && <p className="auth-alert" role="alert">{auth === "setup" ? "Вход через PNK ID пока не настроен." : "Не удалось войти через PNK ID. Попробуйте ещё раз."}</p>}
            <a href={createHref} className="button hero-button"><Icon name="PlusIcon" size={18} /> Создать комнату</a>
            <div className="hero-sources"><span>YouTube</span><span>VK Видео</span><span>RUTUBE</span></div>
          </div>
          <RoomPreview />
        </div>
      </section>
      <section className="how" id="how">
        <div className="wrap how-inner">
          <h2>Как это работает</h2>
          <div className="steps">{steps.map(({ icon, title, text }, index) => <article className="card" key={title}>
            <span className="step-icon"><Icon name={icon} size={23} /></span>
            <h3>{title}</h3><p>{text}</p>
            <div className="step-preview" data-ui aria-hidden="true">
              {index === 0 && <span className="step-link"><Icon name="Link2Icon" size={16} /> Ссылка на видео</span>}
              {index === 1 && <div className="step-avatars"><span className="avatar">А</span><span className="avatar">М</span><span className="avatar"><Icon name="PlusIcon" size={14} /></span></div>}
              {index === 2 && <div className="step-play"><Icon name="Pause" size={17} /><span><i /></span><time>24:18</time></div>}
            </div>
          </article>)}</div>
          <a href={createHref} className="button primary how-action"><Icon name="PlusIcon" size={18} /> Создать комнату</a>
        </div>
      </section>
    </main>
  </>;
}
