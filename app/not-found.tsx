import Link from "next/link";
import { Brand } from "@/components/brand";

export default function NotFound() {
  return <main className="center-layout" id="main"><div className="center-card invite-card">
    <Brand small /><h1>Страница не найдена</h1><p>Проверьте ссылку из приглашения или откройте главную.</p>
    <Link href="/" className="button primary">На главную</Link>
  </div></main>;
}
