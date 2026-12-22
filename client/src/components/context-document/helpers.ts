const TYPE_TINTS = new Map<string, { color: string; bg: string }>([
  ["specs", { color: "var(--accent)", bg: "var(--accent-bg)" }],
  ["docs", { color: "var(--ok)", bg: "var(--ok-bg)" }],
  ["insights", { color: "var(--warn)", bg: "var(--warn-bg)" }],
]);

export function badgeTint(type: string): { color?: string; bg?: string } {
  return TYPE_TINTS.get(type) ?? {};
}

export function splitDocumentPath(path: string): { name: string; folder: string } {
  const cut = path.lastIndexOf("/") + 1;
  return { name: path.slice(cut), folder: path.slice(0, cut) };
}
