import * as paths from "@/lib/streamline-icons";

type IconName = keyof typeof paths | "Play" | "Pause" | "Volume" | "Muted";
const playerIcons = {
  Play: "M4 2.6a.8.8 0 0 1 1.21-.69l7.2 4.4a.8.8 0 0 1 0 1.38l-7.2 4.4A.8.8 0 0 1 4 11.4z",
  Pause: "M3 2h2.5a.5.5 0 0 1 .5.5v9a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5v-9A.5.5 0 0 1 3 2zm5.5 0H11a.5.5 0 0 1 .5.5v9a.5.5 0 0 1-.5.5H8.5a.5.5 0 0 1-.5-.5v-9a.5.5 0 0 1 .5-.5z",
  Volume: "M1 5h2.2l3.2-2.7a.6.6 0 0 1 1 .45v8.5a.6.6 0 0 1-1 .45L3.2 9H1zm8.3.2a.65.65 0 0 1 .9-.1 2.5 2.5 0 0 1 0 3.8.65.65 0 1 1-.8-1 1.2 1.2 0 0 0 0-1.8.65.65 0 0 1-.1-.9zm1.6-1.8a.65.65 0 0 1 .9-.1 4.9 4.9 0 0 1 0 7.4.65.65 0 0 1-.8-1 3.6 3.6 0 0 0 0-5.4.65.65 0 0 1-.1-.9z",
  Muted: "M1 5h2.2l3.2-2.7a.6.6 0 0 1 1 .45v8.5a.6.6 0 0 1-1 .45L3.2 9H1zm8.5.4a.6.6 0 0 1 .85 0l.9.9.9-.9a.6.6 0 1 1 .85.85l-.9.9.9.9a.6.6 0 1 1-.85.85l-.9-.9-.9.9a.6.6 0 1 1-.85-.85l.9-.9-.9-.9a.6.6 0 0 1 0-.85z",
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  if (name in playerIcons) {
    return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 14 14" fill="currentColor"><path d={playerIcons[name as keyof typeof playerIcons]} /></svg>;
  }
  const items = paths[name as keyof typeof paths] as readonly { d: string; fillRule?: "evenodd" | "nonzero"; clipRule?: "evenodd" | "nonzero" }[];
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 14 14" fill="currentColor">{items.map((path) => <path key={path.d} {...path} />)}</svg>;
}
