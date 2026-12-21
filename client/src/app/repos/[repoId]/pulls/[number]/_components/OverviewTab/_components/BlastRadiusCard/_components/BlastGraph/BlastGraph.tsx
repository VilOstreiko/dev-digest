"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { DownstreamImpact } from "@devdigest/shared";
import { useCronLabel } from "../../useCronLabel";
import { GRAPH_WIDTH, LABEL_PADDING_X, NODE_HEIGHT, NODE_WIDTH } from "./constants";
import {
  callerHrefFor,
  hasCallers,
  isTruncated,
  layoutGraph,
  tooltipAnchor,
  truncateLabel,
  type GraphNode,
} from "./helpers";
import { NODE_COLORS, s } from "./styles";

interface BlastGraphProps {
  downstream: DownstreamImpact[];
  repoFullName: string | null;
  indexedSha: string | null;
}

interface HoveredNode {
  node: GraphNode;
  label: string;
}

interface NodeShapeProps {
  node: GraphNode;
  label: string;
  onHover: (hovered: HoveredNode | null) => void;
}

function NodeShape({ node, label, onHover }: NodeShapeProps) {
  const colors = NODE_COLORS[node.kind];
  const clipId = `blast-node-${React.useId().replace(/[^\w-]/g, "")}`;
  const hoverProps = isTruncated(label)
    ? {
        onMouseEnter: () => onHover({ node, label }),
        onMouseLeave: () => onHover(null),
        onFocus: () => onHover({ node, label }),
        onBlur: () => onHover(null),
      }
    : {};
  const body = (
    <>
      <clipPath id={clipId}>
        <rect
          x={node.x + LABEL_PADDING_X}
          y={node.y}
          width={NODE_WIDTH - LABEL_PADDING_X * 2}
          height={NODE_HEIGHT}
        />
      </clipPath>
      <rect
        x={node.x}
        y={node.y}
        width={NODE_WIDTH}
        height={NODE_HEIGHT}
        rx={6}
        fill={colors.fill}
        stroke={colors.stroke}
      />
      <text
        className="mono"
        x={node.x + LABEL_PADDING_X}
        y={node.y + NODE_HEIGHT / 2}
        dominantBaseline="central"
        clipPath={`url(#${clipId})`}
        style={s.label}
      >
        {truncateLabel(label)}
      </text>
    </>
  );
  if (node.href) {
    return (
      <a href={node.href} target="_blank" rel="noopener noreferrer" aria-label={label} {...hoverProps}>
        {body}
      </a>
    );
  }
  return <g {...hoverProps}>{body}</g>;
}

export function BlastGraph({ downstream, repoFullName, indexedSha }: BlastGraphProps) {
  const t = useTranslations("blast");
  const cronLabel = useCronLabel();
  const [hovered, setHovered] = React.useState<HoveredNode | null>(null);

  if (!hasCallers(downstream)) {
    return <span style={s.empty}>{t("graph.empty")}</span>;
  }

  const layout = layoutGraph(downstream, callerHrefFor(repoFullName, indexedSha));
  const byId = new Map(layout.nodes.map((node) => [node.id, node]));

  const legend = [
    { key: "symbol", label: t("graph.legend.changed") },
    { key: "caller", label: t("graph.legend.callers") },
    { key: "endpoint", label: t("graph.legend.endpoints") },
    { key: "cron", label: t("graph.legend.crons") },
  ] as const;

  return (
    <div style={s.wrap}>
      <div style={s.canvas}>
        <svg
          role="img"
          aria-label={t("graph.ariaLabel")}
          viewBox={`0 0 ${GRAPH_WIDTH} ${layout.height}`}
          style={s.svg}
        >
          {layout.edges.map((edge) => {
            const from = byId.get(edge.from);
            const to = byId.get(edge.to);
            if (!from || !to) return null;
            const x1 = from.x + NODE_WIDTH;
            const y1 = from.y + NODE_HEIGHT / 2;
            const x2 = to.x;
            const y2 = to.y + NODE_HEIGHT / 2;
            const mid = (x1 + x2) / 2;
            return (
              <path
                key={edge.id}
                d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`}
                style={s.edge}
              />
            );
          })}
          {layout.nodes.map((node) => (
            <NodeShape
              key={node.id}
              node={node}
              label={node.kind === "cron" ? cronLabel(node.label) : node.label}
              onHover={setHovered}
            />
          ))}
        </svg>
        {hovered && (
          <div
            role="tooltip"
            className="mono"
            style={{ ...s.tooltip, ...tooltipAnchor(hovered.node, layout.height) }}
          >
            {hovered.label}
          </div>
        )}
      </div>
      <div style={s.legend}>
        {legend.map((item) => (
          <span key={item.key} style={s.legendItem}>
            <span
              style={{
                ...s.swatch,
                background: NODE_COLORS[item.key].fill,
                borderStyle: "solid",
                borderTopWidth: 1,
                borderRightWidth: 1,
                borderBottomWidth: 1,
                borderLeftWidth: 1,
                borderTopColor: NODE_COLORS[item.key].stroke,
                borderRightColor: NODE_COLORS[item.key].stroke,
                borderBottomColor: NODE_COLORS[item.key].stroke,
                borderLeftColor: NODE_COLORS[item.key].stroke,
              }}
            />
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}
