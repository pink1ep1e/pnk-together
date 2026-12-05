const marks = {
  hourglass: "M6 3h12M6 21h12M8 3v3.5c0 2 2 3.5 4 5.5-2 2-4 3.5-4 5.5V21M16 3v3.5c0 2-2 3.5-4 5.5 2 2 4 3.5 4 5.5V21",
  gold: "M8 4h8v6a4 4 0 0 1-8 0V4ZM8 6H5v2a4 4 0 0 0 4 4m7-6h3v2a4 4 0 0 1-4 4m-3 2v5m-4 1h8",
  flame: "M12 3c1 4-2 5-2 8a2 2 0 0 0 4 0c0-1 .4-2 1-3 2 2 4 4 4 7a7 7 0 0 1-14 0c0-5 5-7 7-12Z",
  clap: "M4 10h16v10H4zM4 10l-1-4 16-3 1 4M8 5l2 3m4-4 2 3m-6 7 4 2-4 2z",
  series: "M4 8h16v11H4zM9 4l3 4 3-4m-5 7 5 2.5-5 2.5z",
  cinema: "M4 6h16v3a3 3 0 0 0 0 6v3H4v-3a3 3 0 0 0 0-6V6Zm11 3h.01m0 3h.01m0 3h.01",
};

export function AchievementMark({ name }: { name: keyof typeof marks }) {
  return <span className="achievement-mark" aria-hidden="true">
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={marks[name]} /></svg>
  </span>;
}
