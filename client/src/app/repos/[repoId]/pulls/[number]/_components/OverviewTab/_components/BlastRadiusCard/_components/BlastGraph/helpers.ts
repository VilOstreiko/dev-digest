import type { DownstreamImpact } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import {
  COLUMN_X,
  GRAPH_WIDTH,
  LABEL_MAX_CHARS,
  NODE_HEIGHT,
  NODE_WIDTH,
  PADDING,
  ROW_GAP,
} from "./constants";

type Caller = DownstreamImpact["callers"][number];

export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "cron";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  x: number;
  y: number;
  href: string | null;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
}

export interface GraphLayout {
  nodes: GraphNode[];
  edges: GraphEdge[];
  height: number;
}

export type CallerHref = (caller: Caller) => string | null;

export function isTruncated(label: string): boolean {
  return label.length > LABEL_MAX_CHARS;
}

export interface TooltipAnchor {
  left: string;
  top: string;
}

export function tooltipAnchor(node: GraphNode, graphHeight: number): TooltipAnchor {
  return {
    left: `${((node.x + NODE_WIDTH / 2) / GRAPH_WIDTH) * 100}%`,
    top: `${(node.y / graphHeight) * 100}%`,
  };
}

export function truncateLabel(label: string): string {
  if (label.length <= LABEL_MAX_CHARS) return label;
  return `${label.slice(0, LABEL_MAX_CHARS - 1)}…`;
}

export function callerHrefFor(
  repoFullName: string | null,
  indexedSha: string | null,
): CallerHref {
  return (caller) =>
    repoFullName && indexedSha
      ? githubBlobUrl(repoFullName, indexedSha, caller.file, caller.line)
      : null;
}

export function hasCallers(downstream: DownstreamImpact[]): boolean {
  return downstream.some((item) => item.callers.length > 0);
}

function rowY(row: number): number {
  return PADDING + row * (NODE_HEIGHT + ROW_GAP);
}

export function layoutGraph(downstream: DownstreamImpact[], hrefFor: CallerHref): GraphLayout {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const targets = new Map<string, GraphNode>();
  const targetRows: GraphNode[] = [];
  let callerRow = 0;

  const targetNode = (kind: "endpoint" | "cron", label: string): GraphNode => {
    const id = `${kind}:${label}`;
    const existing = targets.get(id);
    if (existing) return existing;
    const node: GraphNode = { id, kind, label, x: COLUMN_X.target, y: 0, href: null };
    targets.set(id, node);
    targetRows.push(node);
    return node;
  };

  downstream.forEach((item, symbolIdx) => {
    const withCallers = item.callers.length > 0;
    if (!withCallers) return;
    const symbolId = `symbol:${symbolIdx}`;
    const firstRow = callerRow;
    const linked = new Set<string>();

    item.callers.forEach((caller, callerIdx) => {
      const callerId = `caller:${symbolIdx}:${callerIdx}`;
      nodes.push({
        id: callerId,
        kind: "caller",
        label: caller.name,
        x: COLUMN_X.caller,
        y: rowY(callerRow),
        href: hrefFor(caller),
      });
      edges.push({ id: `${symbolId}->${callerId}`, from: symbolId, to: callerId });
      callerRow += 1;

      const reached: Array<["endpoint" | "cron", string]> = [
        ...(caller.endpoints ?? []).map((e): ["endpoint", string] => ["endpoint", e]),
        ...(caller.crons ?? []).map((c): ["cron", string] => ["cron", c]),
      ];
      for (const [kind, label] of reached) {
        const target = targetNode(kind, label);
        linked.add(target.id);
        edges.push({ id: `${callerId}->${target.id}`, from: callerId, to: target.id });
      }
    });

    const symbolRow = (firstRow + callerRow - 1) / 2;
    nodes.push({
      id: symbolId,
      kind: "symbol",
      label: item.symbol,
      x: COLUMN_X.symbol,
      y: rowY(symbolRow),
      href: null,
    });

    const leftover: Array<["endpoint" | "cron", string]> = [
      ...item.endpoints_affected.map((e): ["endpoint", string] => ["endpoint", e]),
      ...item.crons_affected.map((c): ["cron", string] => ["cron", c]),
    ];
    for (const [kind, label] of leftover) {
      const target = targetNode(kind, label);
      if (linked.has(target.id)) continue;
      linked.add(target.id);
      edges.push({ id: `${symbolId}->${target.id}`, from: symbolId, to: target.id });
    }
  });

  targetRows.forEach((node, row) => {
    node.y = rowY(row);
    nodes.push(node);
  });

  const rows = Math.max(callerRow, targetRows.length, 1);
  return { nodes, edges, height: rowY(rows) - ROW_GAP + PADDING };
}
