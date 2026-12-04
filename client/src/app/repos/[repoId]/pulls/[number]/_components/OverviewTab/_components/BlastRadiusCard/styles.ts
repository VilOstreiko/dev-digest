import type { CSSProperties } from "react";

const card: CSSProperties = {
  borderStyle: "solid",
  borderTopWidth: 1,
  borderRightWidth: 1,
  borderBottomWidth: 1,
  borderLeftWidth: 1,
  borderTopColor: "var(--border)",
  borderRightColor: "var(--border)",
  borderBottomColor: "var(--border)",
  borderLeftColor: "var(--border)",
  borderRadius: 8,
  background: "var(--bg-elevated)",
  padding: 18,
};

export const s = {
  card,
  headerRight: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  segmented: { display: "inline-flex", alignItems: "center", gap: 4 } satisfies CSSProperties,
  stats: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 16,
    marginBottom: 14,
    fontSize: 13,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  stat: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  statValue: { fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  stack: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  stateBody: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    flexWrap: "wrap",
  } satisfies CSSProperties,
  stateText: { fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  note: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  warnNote: { fontSize: 13, color: "var(--warn)" } satisfies CSSProperties,
} as const;
