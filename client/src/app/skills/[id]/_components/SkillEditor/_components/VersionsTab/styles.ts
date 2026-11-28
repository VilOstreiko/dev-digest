import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 1000 } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  h2: { fontSize: 18, fontWeight: 700 } satisfies CSSProperties,
  subtitle: { fontSize: 13, color: "var(--text-muted)", margin: "6px 0 18px" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  row: (current: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 14,
    padding: "14px 18px",
    borderRadius: 9,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: current ? "var(--border-strong)" : "var(--border)",
    background: current ? "var(--bg-hover)" : "var(--bg-elevated)",
  }),
  versionChip: (current: boolean): CSSProperties => ({
    fontSize: 13,
    fontWeight: 700,
    padding: "4px 9px",
    borderRadius: 6,
    color: current ? "var(--accent)" : "var(--text-secondary)",
    background: current ? "color-mix(in srgb, var(--accent) 14%, transparent)" : "var(--bg-hover)",
  }),
  meta: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  message: (has: boolean): CSSProperties => ({
    fontSize: 14,
    fontWeight: 600,
    color: has ? "var(--text-primary)" : "var(--text-muted)",
  }),
  date: { fontSize: 12, color: "var(--text-muted)", marginTop: 3 } satisfies CSSProperties,
  actions: { display: "flex", gap: 8 } satisfies CSSProperties,
} as const;
