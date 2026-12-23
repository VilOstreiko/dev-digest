import type { IconName } from "@devdigest/ui";
import type { BriefRisk } from "@devdigest/shared";
import type { DiffTarget } from "@/components/diff-viewer";

export const SEVERITY_META: Record<BriefRisk["severity"], { icon: IconName; color: string }> = {
  high: { icon: "AlertOctagon", color: "var(--crit)" },
  medium: { icon: "AlertTriangle", color: "var(--warn)" },
  low: { icon: "Info", color: "var(--text-muted)" },
};

const LINE_SUFFIX_RE = /^(.+?):(\d+)(?:-\d+)?$/;

export function parseFileRef(ref: string): DiffTarget {
  const match = LINE_SUFFIX_RE.exec(ref);
  return match ? { path: match[1]!, line: Number(match[2]) } : { path: ref, line: null };
}
