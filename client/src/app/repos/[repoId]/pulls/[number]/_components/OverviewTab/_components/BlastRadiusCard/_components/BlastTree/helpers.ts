import type { DownstreamImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";

type Caller = DownstreamImpact["callers"][number];

export function callerLabel(caller: Caller): string {
  return `${caller.file}:${caller.line}`;
}

export function callerHref(
  repoFullName: string | null,
  indexedSha: string | null,
  caller: Caller,
): string | null {
  if (!repoFullName || !indexedSha) return null;
  return githubBlobUrl(repoFullName, indexedSha, caller.file, caller.line);
}

export function callerKey(caller: Caller): string {
  return `${caller.depth ?? 1}:${caller.name}:${caller.file}:${caller.line}`;
}

export function symbolKey(item: DownstreamImpact): string {
  return `${item.file ?? ""}:${item.symbol}`;
}
