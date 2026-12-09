"use client";

import { useEffect, useState } from "react";
import { Brand } from "./brand";

export function LandingNav() {
  const [section, setSection] = useState<"home" | "how">("home");

  useEffect(() => {
    const how = document.getElementById("how");
    if (!how) return;
    const observer = new IntersectionObserver(([entry]) => setSection(entry.isIntersecting ? "how" : "home"), {
      rootMargin: "-30% 0px -65% 0px",
    });
    observer.observe(how);
    return () => observer.disconnect();
  }, []);

  return <nav className="landing-nav" aria-label="Навигация по главной" data-section={section}>
    <Brand iconOnly href="#main" current={section === "home"} />
    <a className="landing-nav-how" href="#how" aria-current={section === "how" ? "location" : undefined}>Как это работает</a>
  </nav>;
}
