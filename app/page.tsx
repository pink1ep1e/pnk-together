import Image from "next/image";
import { redirect } from "next/navigation";
import { canAutoSignIn, currentUser } from "@/lib/auth";
import { Header } from "@/components/header";
import { Icon } from "@/components/icon";
import { idOrigin, loginHref } from "@/lib/config";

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
          </div>
          <div className="hero-art" aria-hidden="true">
            <Image src="/together-hero-silver.webp" alt="" fill priority sizes="(max-width: 740px) 55vw, (max-width: 1280px) 40vw, 640px" />
          </div>
        </div>
      </section>
    </main>
  </>;
}
