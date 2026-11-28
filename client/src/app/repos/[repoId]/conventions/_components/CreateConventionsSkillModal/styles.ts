import type { CSSProperties } from "react";

export const s = {
  body: { padding: 24, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  banner: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "12px 14px",
    marginBottom: 12,
    borderRadius: 8,
    background: "var(--accent-bg)",
    color: "var(--text-secondary)",
    fontSize: 13,
  } satisfies CSSProperties,
  bannerIcon: { color: "var(--accent-text)", flexShrink: 0 } satisfies CSSProperties,
  enabledRow: { display: "flex", alignItems: "center", gap: 12, margin: "4px 0 12px" } satisfies CSSProperties,
  enabledLabel: { fontSize: 13, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  enabledHint: { fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center", gap: 10, width: "100%" } satisfies CSSProperties,
  footerNote: { marginRight: "auto", fontSize: 12.5, color: "var(--text-muted)" } satisfies CSSProperties,
  status: { padding: 24, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
  error: { padding: 24, fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
} as const;
