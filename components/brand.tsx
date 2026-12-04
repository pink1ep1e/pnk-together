import Link from "next/link";

export function Brand({ small = false, iconOnly = false }: { small?: boolean; iconOnly?: boolean }) {
  return <Link href="/" className={`brand${small ? " brand-small" : ""}`} aria-label="PNK Together — главная">
    <span className="brand-mark" aria-hidden="true">
      <video src="/cherry-hug-hq.webm" poster="/cherry-hug.png" autoPlay loop muted playsInline />
    </span>
    {!iconOnly && <span>pnk<span className="brand-space"> </span>Together</span>}
  </Link>;
}
