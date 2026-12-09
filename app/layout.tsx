import type { Metadata } from "next";
import "@fontsource-variable/google-sans";
import "@fontsource-variable/unbounded";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "PNK Together — смотрите вместе", template: "%s · PNK Together" },
  description: "Создайте комнату, пригласите друзей и смотрите кино, сериалы и видео вместе.",
  icons: { icon: "/cherry-hug-still.png" },
  openGraph: {
    title: "PNK Together — смотрите вместе",
    description: "Создайте комнату и пригласите друзей на совместный просмотр.",
    locale: "ru_RU",
    type: "website",
  },
  other: { "page-type": "software", "site-kind": "software" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ru" data-type="software" className="m-enter"><body>{children}</body></html>;
}
