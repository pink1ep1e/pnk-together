import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { idOrigin, loginHref } from "@/lib/config";
import { Header } from "@/components/header";
import { CreateForm } from "./form";

export const metadata = { title: "Создать комнату" };

export default async function CreatePage() {
  const user = await currentUser();
  if (!user || user.isGuest) redirect(loginHref("/create"));
  return <>
    <Header user={user} identityOrigin={idOrigin} />
    <main id="main" className="center-layout">
      <div className="center-card">
        <h1>Новая комната</h1>
        <p>Добавьте видео, затем отправьте друзьям приглашение.</p>
        <CreateForm />
      </div>
    </main>
  </>;
}
