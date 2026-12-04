import Link from "next/link";

export function Brand({ small = false, iconOnly = false }: { small?: boolean; iconOnly?: boolean }) {
  return <Link href="/" className={`brand${small ? " brand-small" : ""}`} aria-label="PNK Together — главная">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/logo-together.svg" alt="" width="34" height="32" />
    {!iconOnly && <span>pnk<span className="brand-space"> </span>Together</span>}
  </Link>;
}
