import React from "react";
import { splitDocumentPath } from "./helpers";

const s = {
  path: {
    display: "inline-flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: 10,
    minWidth: 0,
    overflowWrap: "anywhere",
  },
  name: { fontWeight: 600, color: "var(--text-primary)" },
  folder: { fontSize: 12, color: "var(--text-muted)" },
} satisfies Record<string, React.CSSProperties>;

export function DocumentPath({ path }: { path: string }) {
  const { name, folder } = splitDocumentPath(path);
  return (
    <span className="mono" style={s.path} title={path}>
      <span style={s.name}>{name}</span>
      {folder && <span style={s.folder}>{folder}</span>}
    </span>
  );
}
