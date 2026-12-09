import Link from "next/link";

export function Brand({ small = false, iconOnly = false, href = "/", current = false }: { small?: boolean; iconOnly?: boolean; href?: string; current?: boolean }) {
  return <Link href={href} className={`brand${small ? " brand-small" : ""}`} aria-label="PNK Together — главная"
    aria-current={current ? "location" : undefined}>
    <span className="brand-mark" aria-hidden="true" />
    {!iconOnly && <span>pnk<span className="brand-space"> </span>Together</span>}
  </Link>;
}
