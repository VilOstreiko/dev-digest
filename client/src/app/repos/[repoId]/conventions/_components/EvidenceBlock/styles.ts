import type { CSSProperties } from "react";

export const s = {
  block: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--code-bg)",
    overflow: "hidden",
  } satisfies CSSProperties,
  head: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "8px 12px",
    borderBottom: "1px solid var(--border)",
    fontSize: 12.5,
  } satisfies CSSProperties,
  link: {
    color: "var(--text-secondary)",
    textDecoration: "none",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    minWidth: 0,
  } satisfies CSSProperties,
  actions: { marginLeft: "auto", display: "flex", gap: 4 } satisfies CSSProperties,
  iconBtn: {
    display: "inline-grid",
    placeItems: "center",
    width: 24,
    height: 24,
    border: "none",
    borderRadius: 6,
    background: "transparent",
    color: "var(--text-muted)",
    cursor: "pointer",
  } satisfies CSSProperties,
  pre: {
    margin: 0,
    padding: "10px 14px",
    fontSize: 12.5,
    lineHeight: 1.6,
    overflowX: "auto",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
} as const;
