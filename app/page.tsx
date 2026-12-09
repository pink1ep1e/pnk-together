import Image from "next/image";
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

export default async function Landing({ searchParams }: { searchParams: Promise<{ auth?: string }> }) {
  const [user, { auth }] = await Promise.all([currentUser(), searchParams]);
  if (!user && !auth && await canAutoSignIn()) redirect(loginHref("/", true));
  const createHref = user && !user.isGuest ? "/create" : loginHref("/create");
  return <>
    <Header user={user} identityOrigin={idOrigin} landing />
    <main id="main" className="landing-main">
      <section className="hero" data-enter>
        <div className="wrap hero-grid">
          <div className="hero-copy hero-text">
            <h1>Смотрите<br />вместе</h1>
            <p>Кино, сериалы и видео в одной комнате. Найдите фильм или вставьте ссылку и позовите друзей.</p>
            {auth && <p className="auth-alert" role="alert">{auth === "setup" ? "Вход через PNK ID пока не настроен." : "Не удалось войти через PNK ID. Попробуйте ещё раз."}</p>}
            <a href={createHref} className="button hero-button"><Icon name="PlusIcon" size={18} /> Создать комнату</a>
            <div className="hero-sources"><span>YouTube</span><span>VK Видео</span><span>RUTUBE</span></div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <Image src="/together-hero-anime.webp" alt="" fill priority sizes="(max-width: 740px) 90vw, (max-width: 1280px) 52vw, 660px" />
          </div>
        </div>
      </section>
      <section className="how" id="how">
        <div className="wrap how-inner">
          <h2>Как это работает</h2>
          <ol className="steps">{steps.map(({ icon, title, text }) => <li key={title}>
            <span className="step-icon"><Icon name={icon} size={23} /></span>
            <h3>{title}</h3><p>{text}</p>
          </li>)}</ol>
          <a href={createHref} className="button primary how-action"><Icon name="PlusIcon" size={18} /> Создать комнату</a>
        </div>
      </section>
    </main>
  </>;
}
