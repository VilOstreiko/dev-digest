import type { CSSProperties } from "react";

export const s = {
  title: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  titleIcon: { color: "var(--accent)", flexShrink: 0 } satisfies CSSProperties,
  titlePath: { overflowWrap: "anywhere", minWidth: 0 } satisfies CSSProperties,
  meta: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 12, marginTop: 6 } satisfies CSSProperties,
  usedBy: { display: "inline-flex", alignItems: "center", gap: 5 } satisfies CSSProperties,
  card: { marginTop: 16 } satisfies CSSProperties,
  cardFrame: {
    border: "1px solid var(--border)",
    borderRadius: 10,
    padding: "20px 24px",
    fontSize: 14,
    color: "var(--text-secondary)",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  error: { fontSize: 13, color: "var(--crit)", marginTop: 16 } satisfies CSSProperties,
} as const;
