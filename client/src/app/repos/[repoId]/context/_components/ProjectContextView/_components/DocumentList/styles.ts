import type { CSSProperties } from "react";

const row = {
  width: "100%",
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: "9px 10px",
  border: "none",
  borderRadius: 6,
  background: "transparent",
  textAlign: "left",
  fontSize: 13,
  cursor: "pointer",
} satisfies CSSProperties;

export const s = {
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 2,
  } satisfies CSSProperties,
  row,
  rowSelected: { ...row, background: "var(--bg-hover)" } satisfies CSSProperties,
  icon: { flexShrink: 0, color: "var(--text-muted)" } satisfies CSSProperties,
  iconSelected: { flexShrink: 0, color: "var(--accent)" } satisfies CSSProperties,
  path: { flex: 1, minWidth: 0 } satisfies CSSProperties,
} as const;
