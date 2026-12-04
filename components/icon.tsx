import * as paths from "@/lib/streamline-icons";

type IconName = keyof typeof paths | keyof typeof playerIcons;
const playerIcons = {
  Reply: "M5.06 2.47a.75.75 0 0 1 0 1.06L3.34 5.25H7.5a4.75 4.75 0 0 1 4.75 4.75v1a.75.75 0 0 1-1.5 0v-1A3.25 3.25 0 0 0 7.5 6.75H3.34l1.72 1.72A.75.75 0 0 1 4 9.53l-3-3a.75.75 0 0 1 0-1.06l3-3a.75.75 0 0 1 1.06 0Z",
  Smile: "M7 .75a6.25 6.25 0 1 0 0 12.5A6.25 6.25 0 0 0 7 .75Zm0 1.25a5 5 0 1 1 0 10 5 5 0 0 1 0-10ZM4.75 4.5a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Zm4.5 0a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM4.18 8.44a.625.625 0 0 1 1.14-.52 1.85 1.85 0 0 0 3.36 0 .625.625 0 1 1 1.14.52 3.1 3.1 0 0 1-5.64 0Z",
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
