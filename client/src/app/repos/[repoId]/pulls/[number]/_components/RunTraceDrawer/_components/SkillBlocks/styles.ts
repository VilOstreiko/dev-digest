import type { CSSProperties } from "react";

export const s = {
  wrap: {
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "color-mix(in srgb, var(--accent) 35%, var(--border))",
    marginBottom: 8,
    background: "color-mix(in srgb, var(--accent) 5%, transparent)",
  } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 10, padding: "8px 12px" } satisfies CSSProperties,
  dot: { width: 7, height: 7, borderRadius: 2, background: "var(--accent)" } satisfies CSSProperties,
  title: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  list: { padding: "0 8px 0 20px" } satisfies CSSProperties,
} as const;
