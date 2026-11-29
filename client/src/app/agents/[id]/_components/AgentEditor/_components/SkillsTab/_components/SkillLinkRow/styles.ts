import type { CSSProperties } from "react";

export const s = {
  row: (active: boolean, dragOver: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "10px 14px",
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: dragOver ? "var(--accent)" : "var(--border)",
    background: active ? "var(--bg-hover)" : "var(--bg-elevated)",
    marginBottom: 8,
  }),
  handle: (draggable: boolean): CSSProperties => ({
    display: "inline-flex",
    color: "var(--text-muted)",
    cursor: draggable ? "grab" : "default",
    opacity: draggable ? 1 : 0.4,
  }),
  name: { flex: 1, fontSize: 14, fontWeight: 600, color: "var(--text-primary)", minWidth: 0 } satisfies CSSProperties,
  globallyOff: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
