import type { CSSProperties } from "react";

export const s = {
  layout: { display: "flex", height: "calc(100vh - 52px)" } satisfies CSSProperties,
  aside: {
    width: 320,
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    gap: 12,
    padding: "18px 12px",
    overflow: "auto",
    borderRight: "1px solid var(--border)",
    background: "var(--bg-surface)",
  } satisfies CSSProperties,
  heading: { padding: "0 8px" } satisfies CSSProperties,
  count: { fontSize: 13, color: "var(--text-muted)", marginTop: -8 } satisfies CSSProperties,
  main: { flex: 1, minWidth: 0, overflow: "auto" } satisfies CSSProperties,
  state: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 8,
    padding: "32px 28px",
  } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 12, padding: "28px 32px" } satisfies CSSProperties,
} as const;
