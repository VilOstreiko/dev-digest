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
  stack: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  stateCard: {
    ...card,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    flexWrap: "wrap",
  } satisfies CSSProperties,
  stateText: { fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  summaryCard: { ...card, display: "flex", alignItems: "flex-start", gap: 14 } satisfies CSSProperties,
  summary: {
    flex: 1,
    minWidth: 0,
    margin: 0,
    fontSize: 14,
    lineHeight: 1.55,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  missing: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  missingTitle: { color: "var(--warn)", fontWeight: 600 } satisfies CSSProperties,
  missingList: { margin: "4px 0 0", paddingLeft: 18, lineHeight: 1.5 } satisfies CSSProperties,
} as const;
