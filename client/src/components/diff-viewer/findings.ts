import type { ReactNode } from "react";
import type { FindingRecord } from "@devdigest/shared";
import { lineKey, partitionByKey } from "./comments";

export interface DiffFindingApi {
  findings: FindingRecord[];
  flaggedPaths: ReadonlySet<string>;
  show: boolean;
  renderFinding: (f: FindingRecord) => ReactNode;
}

export function partitionFindings(
  findings: FindingRecord[],
  renderedKeys: Set<string>,
): { matched: Map<string, FindingRecord[]>; unmatched: FindingRecord[] } {
  return partitionByKey(findings, (f) => lineKey("RIGHT", f.start_line), renderedKeys);
}
