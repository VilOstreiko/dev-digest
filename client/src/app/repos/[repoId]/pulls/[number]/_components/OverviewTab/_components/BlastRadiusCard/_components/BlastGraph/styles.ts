import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  svg: { width: "100%", maxWidth: 720, height: "auto" } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  legend: {
    display: "flex",
    flexWrap: "wrap",
    gap: 14,
    fontSize: 12,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  swatch: {
    width: 10,
    height: 10,
    borderRadius: 3,
    display: "inline-block",
  } satisfies CSSProperties,
  edge: { stroke: "var(--border-strong)", strokeWidth: 1, fill: "none" } satisfies CSSProperties,
  label: { fontSize: 12, fill: "var(--text-primary)" } satisfies CSSProperties,
};

export const NODE_COLORS = {
  symbol: { fill: "var(--accent-bg)", stroke: "var(--accent)" },
  caller: { fill: "var(--bg-surface)", stroke: "var(--border-strong)" },
  endpoint: { fill: "var(--accent-bg)", stroke: "var(--accent)" },
  cron: { fill: "var(--warn-bg)", stroke: "var(--warn)" },
} as const;
