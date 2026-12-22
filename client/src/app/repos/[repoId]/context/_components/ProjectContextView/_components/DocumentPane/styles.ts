import type { CSSProperties } from "react";

export const s = {
  header: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    padding: "20px 32px",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  title: { margin: 0, fontSize: 15, minWidth: 0 } satisfies CSSProperties,
  meta: {
    display: "flex",
    alignItems: "center",
    gap: 18,
    fontSize: 13,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  agents: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  body: {
    maxWidth: 760,
    padding: "24px 32px 48px",
    fontSize: 14,
    color: "var(--text-secondary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
} as const;
