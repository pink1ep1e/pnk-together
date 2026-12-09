"use client";

import { useId, useState, type ReactNode } from "react";

export function AchievementDisclosure({ count, children }: { count: number; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  return <div className="achievement-disclosure" data-expanded={expanded}>
    <button className="achievement-toggle" type="button" aria-expanded={expanded} aria-controls={panelId}
      onClick={() => setExpanded(!expanded)}>
      <span>{expanded ? "Свернуть достижения" : "Показать остальные достижения"}</span>
      <span className="achievement-toggle-count">{count}</span>
      <svg className="achievement-toggle-arrow" aria-hidden="true" width="17" height="17" viewBox="0 0 16 16" fill="none">
        <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
    <div id={panelId} className="achievement-disclosure-panel" inert={!expanded}>
      <div className="achievement-disclosure-content">{children}</div>
    </div>
  </div>;
}
