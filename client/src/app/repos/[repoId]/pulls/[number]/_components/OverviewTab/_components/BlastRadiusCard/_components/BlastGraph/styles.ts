import type { CSSProperties } from "react";
import { LABEL_FONT_SIZE } from "./constants";

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  canvas: { position: "relative", width: "100%", maxWidth: 720 } satisfies CSSProperties,
  svg: { display: "block", width: "100%", height: "auto" } satisfies CSSProperties,
  tooltip: {
    position: "absolute",
    transform: "translate(-50%, calc(-100% - 6px))",
    width: "max-content",
    maxWidth: 320,
    padding: "4px 8px",
    borderRadius: 6,
    borderStyle: "solid",
    borderWidth: 1,
    borderColor: "var(--border-strong)",
    background: "var(--bg-hover)",
    color: "var(--text-primary)",
    fontSize: LABEL_FONT_SIZE,
    lineHeight: 1.4,
    overflowWrap: "anywhere",
    pointerEvents: "none",
    zIndex: 1,
  } satisfies CSSProperties,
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
  label: { fontSize: LABEL_FONT_SIZE, fill: "var(--text-primary)" } satisfies CSSProperties,
};

export const NODE_COLORS = {
  symbol: { fill: "var(--accent-bg)", stroke: "var(--accent)" },
  caller: { fill: "var(--bg-surface)", stroke: "var(--border-strong)" },
  endpoint: { fill: "var(--accent-bg)", stroke: "var(--accent)" },
  cron: { fill: "var(--warn-bg)", stroke: "var(--warn)" },
} as const;
