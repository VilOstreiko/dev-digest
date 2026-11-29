import type { CSSProperties } from "react";
import type { DiffLine } from "./helpers";

const LINE_COLOR: Record<DiffLine["kind"], string> = {
  same: "transparent",
  add: "color-mix(in srgb, var(--ok) 14%, transparent)",
  del: "color-mix(in srgb, var(--crit) 14%, transparent)",
};

export const s = {
  footer: { display: "flex", justifyContent: "flex-end" } satisfies CSSProperties,
  pre: { margin: 0, padding: "12px 0", fontSize: 12.5, lineHeight: 1.6, whiteSpace: "pre-wrap" } satisfies CSSProperties,
  line: (kind: DiffLine["kind"]): CSSProperties => ({
    background: LINE_COLOR[kind],
    padding: "0 20px",
    color: kind === "same" ? "var(--text-secondary)" : "var(--text-primary)",
  }),
  mark: { display: "inline-block", width: 18, color: "var(--text-muted)", userSelect: "none" } satisfies CSSProperties,
  empty: { padding: 24, fontSize: 14, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
