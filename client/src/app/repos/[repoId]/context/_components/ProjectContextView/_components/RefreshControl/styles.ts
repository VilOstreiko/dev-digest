import type { CSSProperties } from "react";

export const s = {
  control: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  status: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  failed: { fontSize: 12.5, color: "var(--warn)" } satisfies CSSProperties,
} as const;
